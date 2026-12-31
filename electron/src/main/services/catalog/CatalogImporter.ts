// One user-initiated catalog import: validate the selected source, stage a fresh generation, generate the
// Floor art map, verify the candidate and atomically activate it. Failed or cancelled attempts touch nothing.

import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import {
  CATALOG_PROFILE,
  CORE_MEMBERS,
  SOURCE_MEMBERS,
  memberCapabilities,
  manifestDigestInput,
  type CatalogMemberRecord,
  type CatalogSnapshot,
} from "../../../domain/backend/catalog/catalogManifest";
import type { FeatureReadiness } from "../../../domain/backend/catalog/catalogReadiness";
import { writeFloorArtMap } from "./CatalogArtMapWriter";
import {
  activatedMessage,
  baseResult,
  cancelled,
  ImportCancelled,
  rejected,
  rejectMissingCore,
  type CatalogImportResult,
  type ImportMode,
  type ImportState,
} from "./CatalogImportResults";
import type { CatalogStore } from "./CatalogStore";
import { sha256Hex } from "./CatalogStoreFiles";
import { coreContentErrorFor, missingOptionalFor, readCatalogSourceWithRes } from "./CatalogSource";

export type { CatalogImportResult, ImportMode } from "./CatalogImportResults";

export interface CatalogImportOptions {
  sourceDirectory: string;
  mode?: ImportMode;
  signal?: AbortSignal;
  /** Generation a running session already holds; a new activation is then only picked up on restart. */
  sessionGenerationId?: string | null;
  operationId?: string;
  onState?: (state: ImportState) => void;
}

export interface CatalogImporterOptions {
  store: CatalogStore;
  rendererRoot: string;
  now?: () => Date;
  randomId?: () => string;
}

/** Read one active member for a repair seed only when its length and digest still match the manifest. */
async function readVerifiedMember(filesRoot: string, member: CatalogMemberRecord): Promise<Buffer | null> {
  try {
    const bytes = await fs.readFile(path.join(filesRoot, member.name));
    return bytes.byteLength === member.bytes && sha256Hex(bytes) === member.sha256 ? bytes : null;
  } catch {
    return null;
  }
}

export class CatalogImporter {
  private readonly store: CatalogStore;
  private readonly rendererRoot: string;
  private readonly now: () => Date;
  private readonly randomId: () => string;
  private running = false;

  /** Receives the managed store and the renderer root whose bundled pictures the Floor map references. */
  constructor(options: CatalogImporterOptions) {
    this.store = options.store;
    this.rendererRoot = path.resolve(options.rendererRoot);
    this.now = options.now ?? (() => new Date());
    this.randomId =
      options.randomId ??
      (() =>
        randomUUID()
          .replace(/[^A-Za-z0-9]/g, "")
          .slice(0, 12));
  }

  /** Run one import; a second request while one is in progress is rejected without touching anything. */
  async importCatalog(options: CatalogImportOptions): Promise<CatalogImportResult> {
    const operationId = options.operationId ?? `op-${randomUUID()}`;
    const mode = options.mode ?? "initial";
    if (this.running) {
      return {
        ...baseResult(operationId, options.sourceDirectory, mode),
        state: "rejected",
        message: "An import is already in progress. Let it finish or cancel it before starting another.",
      };
    }
    this.running = true;
    try {
      return await this.run(operationId, mode, options);
    } finally {
      this.running = false;
    }
  }

  /** Validating and planning: read the source, optionally seed from the active generation, merge, then stage. */
  private async run(
    operationId: string,
    mode: ImportMode,
    options: CatalogImportOptions,
  ): Promise<CatalogImportResult> {
    const result = baseResult(operationId, options.sourceDirectory, mode);
    try {
      options.onState?.("validating");
      if (options.signal?.aborted) return cancelled(result);
      const source = await readCatalogSourceWithRes(options.sourceDirectory);
      if (source.error) return rejected(result, `Not imported: ${source.error}`, source.missingCore);
      if (source.missingCore.length > 0 && mode !== "repair") return rejectMissingCore(result, source.missingCore);
      const seed = mode === "repair" ? await this.seedFromActive() : new Map<string, Buffer>();
      const members = new Map<string, Buffer>([...seed, ...source.members]);
      const missingCore = CORE_MEMBERS.filter((name) => !members.has(name));
      if (missingCore.length > 0) return rejectMissingCore(result, missingCore);
      const contentError = coreContentErrorFor(members);
      if (contentError) return rejected(result, `Not imported: ${contentError}`);
      result.catalogProfile = CATALOG_PROFILE;
      return await this.stage(result, members, options);
    } catch (error) {
      if (error instanceof ImportCancelled) return cancelled(result);
      const detail = error instanceof Error ? error.message : String(error);
      await this.removeStaging(operationId);
      return {
        ...result,
        state: "failed",
        message: `Not imported: ${detail} Nothing was activated; the previous catalog and player data are unchanged.`,
      };
    }
  }

  /** Stage, generate the map and manifest, verify, and activate the candidate generation. */
  private async stage(
    result: CatalogImportResult,
    members: Map<string, Buffer>,
    options: CatalogImportOptions,
  ): Promise<CatalogImportResult> {
    options.onState?.("staging");
    const staging = this.store.stagingPath(result.operationId);
    await fs.rm(staging, { recursive: true, force: true });
    await fs.mkdir(path.join(staging, "files"), { recursive: true });
    await fs.mkdir(path.join(staging, "derived"), { recursive: true });
    try {
      const records = await this.writeMembers(staging, members, options);
      const mapRecord = await writeFloorArtMap(staging, members, this.rendererRoot, options.signal);
      const generationId = `gen-${this.now().getTime()}-${this.randomId()}`;
      const manifest = this.manifest(generationId, records, mapRecord);
      await fs.writeFile(path.join(staging, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
      return await this.commit(result, staging, generationId, members, options);
    } catch (error) {
      await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  }

  /** Copy the merged member set into staging, verifying the copied bytes and recording length/digest. */
  private async writeMembers(
    staging: string,
    members: Map<string, Buffer>,
    options: CatalogImportOptions,
  ): Promise<CatalogMemberRecord[]> {
    const records: CatalogMemberRecord[] = [];
    for (const name of SOURCE_MEMBERS) {
      if (options.signal?.aborted) throw new ImportCancelled();
      const bytes = members.get(name);
      if (!bytes) continue;
      const digest = sha256Hex(bytes);
      const target = path.join(staging, "files", name);
      await fs.writeFile(target, bytes);
      const written = await fs.readFile(target);
      if (written.byteLength !== bytes.byteLength || sha256Hex(written) !== digest) {
        throw new Error(`The copy of ${name} did not verify.`);
      }
      records.push({ name, bytes: bytes.byteLength, sha256: digest, capabilities: memberCapabilities(name) });
    }
    return records;
  }

  /** Build the signed manifest for the staged generation. */
  private manifest(
    generationId: string,
    members: CatalogMemberRecord[],
    floorArtMap: { file: string; bytes: number; sha256: string; pictureSet: string },
  ): CatalogSnapshot {
    const body = {
      generationId,
      schemaVersion: 1,
      catalogProfile: CATALOG_PROFILE,
      createdAt: this.now().toISOString(),
      members,
      floorArtMap,
    };
    const digest = sha256Hex(Buffer.from(manifestDigestInput(body)));
    return { ...body, integrity: { algorithm: "sha256", manifestSha256: digest } };
  }

  /** Move the verified staging folder to its final generation name, verify it, and atomically activate it. */
  private async commit(
    result: CatalogImportResult,
    staging: string,
    generationId: string,
    members: Map<string, Buffer>,
    options: CatalogImportOptions,
  ): Promise<CatalogImportResult> {
    options.onState?.("verifying");
    const destination = path.join(this.store.generationsDir, generationId);
    await fs.mkdir(this.store.generationsDir, { recursive: true });
    await fs.rename(staging, destination);
    try {
      const read = await this.store.readGeneration(generationId);
      if (read.error) throw new Error(read.error);
      if (options.signal?.aborted) throw new ImportCancelled();
      const pendingRestart = Boolean(options.sessionGenerationId);
      await this.store.activate(generationId, { pendingRestart });
      const loaded = await this.store.loadGeneration(generationId);
      const readiness = loaded?.readiness ?? [];
      return this.activated(result, generationId, members, readiness, pendingRestart);
    } catch (error) {
      await fs.rm(destination, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  }

  /** Shape the final activated result from the committed generation. */
  private activated(
    result: CatalogImportResult,
    generationId: string,
    members: Map<string, Buffer>,
    readiness: FeatureReadiness[],
    pendingRestart: boolean,
  ): CatalogImportResult {
    return {
      ...result,
      state: "activated",
      generationId,
      importedMembers: SOURCE_MEMBERS.filter((name) => members.has(name)),
      missingOptional: missingOptionalFor(new Set(members.keys())),
      missingCore: [],
      readiness,
      pendingRestart,
      message: activatedMessage(readiness, pendingRestart),
    };
  }

  /** Valid active members become the base of a repair candidate; valid unrelated members stay. */
  private async seedFromActive(): Promise<Map<string, Buffer>> {
    const active = await this.store.active();
    const seed = new Map<string, Buffer>();
    if (active.status !== "valid") return seed;
    for (const member of active.loaded.snapshot.members) {
      const bytes = await readVerifiedMember(active.loaded.filesRoot, member);
      if (bytes) seed.set(member.name, bytes);
    }
    return seed;
  }

  /** Best-effort staging removal after a failure. */
  private async removeStaging(operationId: string): Promise<void> {
    await fs.rm(this.store.stagingPath(operationId), { recursive: true, force: true }).catch(() => undefined);
  }
}
