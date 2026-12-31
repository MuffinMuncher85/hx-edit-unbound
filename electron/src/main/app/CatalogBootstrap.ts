// Startup catalog selection: use the verified managed snapshot when one is active, offer a one-time migration for a
// legacy direct source, and otherwise guide a new user through a one-time native import before any session starts.

import type { CatalogSnapshot } from "../../domain/backend/catalog/catalogManifest";
import { coreUsable, type FeatureReadiness } from "../../domain/backend/catalog/catalogReadiness";
import type { IConfigStore } from "../services/ConfigStore";
import type { CatalogImportResult } from "../services/catalog/CatalogImporter";
import type { CatalogStore, LoadedCatalogSnapshot } from "../services/catalog/CatalogStore";
import type { IPathResolver } from "../services/PathResolver";
import type { CatalogDialog } from "./CatalogDialog";
import { legacyCatalogSource } from "./LegacyCatalogSource";

export interface CatalogStart {
  /** The resource directory the catalog consumers read: a managed generation's files folder, or a legacy folder. */
  resources: string;
  snapshot: CatalogSnapshot | null;
  source: "managed" | "legacy";
  readiness?: FeatureReadiness[];
}

export interface CatalogBootstrapOptions {
  appName: string;
  store: CatalogStore;
  dialog: CatalogDialog;
  configStore: IConfigStore;
  paths: IPathResolver;
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  logger: { log(line: string): void };
}

/** The marker recording that the one-time migration offer was made; it is not an operational catalog path. */
const OFFER_MARKER = "catalogMigrationOffered";

export class CatalogBootstrap {
  constructor(private readonly options: CatalogBootstrapOptions) {}

  /** Resolve the catalog to use before the session starts; null means the user quit the setup flow. */
  async resolve(): Promise<CatalogStart | null> {
    await this.options.store.cleanupAbandonedStaging();
    const active = await this.options.store.beginStartup();
    if (active.status === "valid" && coreUsable(active.loaded.readiness)) return this.managed(active.loaded);
    if (active.status === "none") return this.firstRun();
    const reason = active.status === "invalid" ? active.reason : "The managed catalog has no usable Core data.";
    return this.recover(reason);
  }

  /** Normal startup: only the managed snapshot is used; no legacy lookup happens here. */
  private managed(loaded: LoadedCatalogSnapshot): CatalogStart {
    this.options.logger.log(`catalog: active generation ${loaded.snapshot.generationId}`);
    return {
      resources: loaded.filesRoot,
      snapshot: loaded.snapshot,
      source: "managed",
      readiness: loaded.readiness,
    };
  }

  /** No managed state: migrate an existing legacy setup, or guide a new user through the first import. */
  private async firstRun(): Promise<CatalogStart | null> {
    const config = this.options.configStore.load();
    const legacy = legacyCatalogSource({
      config,
      paths: this.options.paths,
      env: this.options.env,
      platform: this.options.platform,
    });
    if (legacy) return this.migrate(legacy, config);
    return this.firstImport();
  }

  /** Offer the one-time migration; refusal or failure preserves the working legacy setup. */
  private async migrate(legacy: string, config: Record<string, unknown>): Promise<CatalogStart | null> {
    if (config[OFFER_MARKER] === true) return this.legacy(legacy);
    if (!(await this.options.dialog.offerMigration())) {
      this.markOffer(config);
      return this.legacy(legacy);
    }
    const result = await this.options.dialog.importInteractive({ mode: "migration", sourceDirectory: legacy });
    if (!result || result.state !== "activated" || !result.generationId) return this.legacy(legacy);
    this.completeMigration(config);
    return this.load(result.generationId);
  }

  /** New installation: explain the requirement and import before any session starts. */
  private async firstImport(): Promise<CatalogStart | null> {
    const result = await this.options.dialog.importInteractive({ mode: "initial", intro: true });
    if (!result || result.state !== "activated" || !result.generationId) return null;
    return this.load(result.generationId);
  }

  /** Managed state exists but cannot be used: report it and offer a managed repair; never fall back to legacy. */
  private async recover(reason: string): Promise<CatalogStart | null> {
    const result = await importInteractiveRecover(this.options.dialog, reason);
    if (!result || result.state !== "activated" || !result.generationId) return null;
    return this.load(result.generationId);
  }

  /** Load and describe a freshly activated generation. */
  private async load(generationId: string): Promise<CatalogStart | null> {
    const loaded = await this.options.store.loadGeneration(generationId);
    if (!loaded) return null;
    return this.managed(loaded);
  }

  /** Keep using the existing direct-source setup after a declined or failed migration. */
  private legacy(resources: string): CatalogStart {
    this.options.logger.log("catalog: legacy direct source retained");
    return { resources, snapshot: null, source: "legacy" };
  }

  /** Record that the one-time offer was made without clearing the existing source setting. */
  private markOffer(config: Record<string, unknown>): void {
    this.options.configStore.save({ ...config, [OFFER_MARKER]: true });
  }

  /** After a successful migration, clear the remembered legacy source and ignore it from then on. */
  private completeMigration(config: Record<string, unknown>): void {
    const { resources: _removed, ...rest } = config;
    this.options.configStore.save({ ...rest, [OFFER_MARKER]: true });
  }
}

/** Show the managed-catalog failure dialog, then run the interactive repair import when the user accepts. */
async function importInteractiveRecover(dialog: CatalogDialog, reason: string): Promise<CatalogImportResult | null> {
  if (!(await dialog.offerRepair(reason))) return null;
  return dialog.importInteractive({ mode: "repair" });
}
