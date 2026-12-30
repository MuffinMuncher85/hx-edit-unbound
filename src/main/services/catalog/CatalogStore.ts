// The application-owned managed catalog store: immutable generations below the per-user catalog folder, a small
// atomic active-state record, integrity verification before selection, and startup cleanup of abandoned staging.

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

import {
  CATALOG_STATE_SCHEMA_VERSION,
  FLOOR_ART_MAP_FILE,
  FLOOR_ART_PICTURE_SET,
  manifestDigestInput,
  validateCatalogManifest,
  type CatalogSnapshot,
} from "../../../domain/backend/catalog/catalogManifest";
import { deriveCatalogReadiness, type FeatureReadiness } from "../../../domain/backend/catalog/catalogReadiness";
import { isValidGenerationId, parseActiveState, sha256Hex, writeJsonAtomic } from "./CatalogStoreFiles";
import type { ActiveCatalogState } from "./CatalogStoreState";

export type { ActiveCatalogState } from "./CatalogStoreState";

export interface LoadedCatalogSnapshot {
  snapshot: CatalogSnapshot;
  generationRoot: string;
  filesRoot: string;
  readiness: FeatureReadiness[];
  pendingRestart: boolean;
}

export type ActiveCatalogResult =
  { status: "none" } | { status: "valid"; loaded: LoadedCatalogSnapshot } | { status: "invalid"; reason: string };

export interface CatalogStoreOptions {
  /** The per-user `catalog` folder, resolved from Electron's userData by the composition root. */
  root: string;
  /** The renderer root whose bundled Floor pictures the generated map references; used for readiness only. */
  rendererRoot?: string;
  /** Optional log line sink; failures still travel back in the result. */
  log?: (line: string) => void;
}

export interface GenerationRead {
  snapshot?: CatalogSnapshot;
  floorArtPictures: boolean;
  error?: string;
}

/** Whether a value looks like the generated Floor art map document; returns its picture list when it does. */
function floorArtPictures(value: unknown): string[] | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.pictureSet !== FLOOR_ART_PICTURE_SET || !Array.isArray(record.pictures)) return null;
  return record.pictures.every((item) => typeof item === "string") ? (record.pictures as string[]) : null;
}

export class CatalogStore {
  readonly root: string;
  readonly statePath: string;
  readonly generationsDir: string;
  private readonly rendererRoot?: string;
  private readonly log: (line: string) => void;

  /** Receives the per-user catalog root and optional renderer root. */
  constructor(options: CatalogStoreOptions) {
    this.root = path.resolve(options.root);
    this.statePath = path.join(this.root, "state.json");
    this.generationsDir = path.join(this.root, "generations");
    if (options.rendererRoot) this.rendererRoot = options.rendererRoot;
    this.log = options.log ?? (() => undefined);
  }

  /** The staging folder for one import attempt; siblings of `generations/` so rename stays on one filesystem. */
  stagingPath(operationId: string): string {
    return path.join(this.root, `.staging-${operationId.replace(/[^A-Za-z0-9._-]/g, "_")}`);
  }

  /** Read `state.json`; a missing file is "no managed catalog", a malformed or unsupported one is an error. */
  async readState(): Promise<{ state: ActiveCatalogState | null; error: string | null }> {
    let text: string | null = null;
    try {
      text = await fs.readFile(this.statePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        return { state: null, error: "The managed catalog state could not be read." };
      }
    }
    return parseActiveState(text);
  }

  /** Atomically replace the active-state record. */
  async writeState(state: ActiveCatalogState): Promise<void> {
    await writeJsonAtomic(this.statePath, state);
  }

  /** Read and validate one generation's manifest, members and derived map without selecting it. */
  async readGeneration(generationId: string): Promise<GenerationRead> {
    if (!isValidGenerationId(generationId)) {
      return { floorArtPictures: false, error: "The generation identifier is invalid." };
    }
    const generationRoot = path.join(this.generationsDir, generationId);
    let manifestText: string;
    try {
      manifestText = await fs.readFile(path.join(generationRoot, "manifest.json"), "utf8");
    } catch {
      return { floorArtPictures: false, error: "The catalog generation manifest is missing or unreadable." };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(manifestText);
    } catch {
      return { floorArtPictures: false, error: "The catalog generation manifest is not valid JSON." };
    }
    const errors = validateCatalogManifest(parsed);
    if (errors.length > 0) return { floorArtPictures: false, error: errors[0] };
    const snapshot = parsed as CatalogSnapshot;
    if (snapshot.generationId !== generationId) {
      return { floorArtPictures: false, error: "The catalog generation manifest belongs to another generation." };
    }
    const expected = createHash("sha256").update(manifestDigestInput(snapshot)).digest("hex");
    if (expected !== snapshot.integrity.manifestSha256) {
      return { floorArtPictures: false, error: "The catalog manifest integrity check failed." };
    }
    const memberError = await this.verifyMembers(snapshot, path.join(generationRoot, "files"));
    if (memberError) return { floorArtPictures: false, error: memberError };
    const art = await this.verifyFloorArtMap(snapshot, generationRoot);
    if (art.error) return { floorArtPictures: false, error: art.error };
    return { snapshot, floorArtPictures: art.pictures };
  }

  /** Verify every declared member's length and digest against the files on disk. */
  private async verifyMembers(snapshot: CatalogSnapshot, filesRoot: string): Promise<string | null> {
    for (const member of snapshot.members) {
      const file = path.join(filesRoot, member.name);
      let info: Awaited<ReturnType<typeof fs.lstat>>;
      try {
        info = await fs.lstat(file);
      } catch {
        return `Catalog member ${member.name} is missing.`;
      }
      if (!info.isFile()) return `Catalog member ${member.name} is not a regular file.`;
      let bytes: Buffer;
      try {
        bytes = await fs.readFile(file);
      } catch {
        return `Catalog member ${member.name} could not be read.`;
      }
      if (bytes.byteLength !== member.bytes || sha256Hex(bytes) !== member.sha256) {
        return `Catalog member ${member.name} failed its integrity check.`;
      }
    }
    return null;
  }

  /** Verify the generated Floor art map's declared bytes/digest and whether its bundled pictures still exist. */
  private async verifyFloorArtMap(
    snapshot: CatalogSnapshot,
    generationRoot: string,
  ): Promise<{ error?: string; pictures: boolean }> {
    const record = snapshot.floorArtMap;
    if (record.file !== FLOOR_ART_MAP_FILE) return { pictures: false, error: "The Floor art map name is invalid." };
    let bytes: Buffer;
    try {
      bytes = await fs.readFile(path.join(generationRoot, "derived", record.file));
    } catch {
      return { pictures: false, error: "The generated Floor art map is missing." };
    }
    if (bytes.byteLength !== record.bytes || sha256Hex(bytes) !== record.sha256) {
      return { pictures: false, error: "The generated Floor art map failed its integrity check." };
    }
    if (record.pictureSet !== FLOOR_ART_PICTURE_SET) {
      return { pictures: false, error: "The Floor art picture set is not recognised." };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(bytes.toString("utf8"));
    } catch {
      return { pictures: false, error: "The generated Floor art map is not valid JSON." };
    }
    const pictures = floorArtPictures(parsed);
    if (!pictures) return { pictures: false, error: "The generated Floor art map is malformed." };
    const root = this.rendererRoot;
    return { pictures: !!root && pictures.every((relative) => existsSync(path.join(root, relative))) };
  }

  /** Verify one generation and compute its readiness without changing state. */
  async loadGeneration(generationId: string): Promise<LoadedCatalogSnapshot | null> {
    const read = await this.readGeneration(generationId);
    if (!read.snapshot || read.error) return null;
    const readiness = deriveCatalogReadiness({
      structurallyValid: true,
      members: read.snapshot.members.map((member) => member.name),
      floorArtPictures: read.floorArtPictures,
    });
    return {
      snapshot: read.snapshot,
      generationRoot: path.join(this.generationsDir, generationId),
      filesRoot: path.join(this.generationsDir, generationId, "files"),
      readiness,
      pendingRestart: false,
    };
  }

  /** Resolve the generation named by `state.json` and verify it before use; never consults a legacy source. */
  async active(): Promise<ActiveCatalogResult> {
    const { state, error } = await this.readState();
    if (error) return { status: "invalid", reason: error };
    if (!state) return { status: "none" };
    const loaded = await this.loadGeneration(state.activeGeneration);
    if (!loaded) {
      return { status: "invalid", reason: "The active managed catalog failed its integrity check." };
    }
    return {
      status: "valid",
      loaded: { ...loaded, pendingRestart: state.pendingRestartGeneration === state.activeGeneration },
    };
  }

  /**
   * Startup selection: verify the active record, promote a pending generation, and clear the pending marker.
   * Returns the loaded snapshot immediately before a session is started so the session holds this generation.
   */
  async beginStartup(): Promise<ActiveCatalogResult> {
    const result = await this.active();
    if (result.status !== "valid") return result;
    const { state } = await this.readState();
    if (state?.pendingRestartGeneration) {
      await this.writeState({ schemaVersion: CATALOG_STATE_SCHEMA_VERSION, activeGeneration: state.activeGeneration });
      return { status: "valid", loaded: { ...result.loaded, pendingRestart: false } };
    }
    return result;
  }

  /** Atomically select a verified generation. `pendingRestart` records that a session still uses an older one. */
  async activate(generationId: string, options: { pendingRestart?: boolean } = {}): Promise<void> {
    if (!isValidGenerationId(generationId)) throw new Error("The generation identifier is invalid.");
    const loaded = await this.loadGeneration(generationId);
    if (!loaded) throw new Error("The candidate catalog generation did not verify.");
    const state: ActiveCatalogState = {
      schemaVersion: CATALOG_STATE_SCHEMA_VERSION,
      activeGeneration: generationId,
      ...(options.pendingRestart ? { pendingRestartGeneration: generationId } : {}),
    };
    await this.writeState(state);
  }

  /** Remove abandoned staging folders after startup; active generations are never touched. */
  async cleanupAbandonedStaging(): Promise<void> {
    let entries: string[];
    try {
      entries = await fs.readdir(this.root);
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.startsWith(".staging-")) continue;
      try {
        await fs.rm(path.join(this.root, entry), { recursive: true, force: true });
      } catch {
        this.log(`could not remove abandoned catalog staging ${entry}`);
      }
    }
  }

  /** Existing generation directory names, newest last as read from disk. */
  async listGenerations(): Promise<string[]> {
    try {
      const entries = await fs.readdir(this.generationsDir, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory() && isValidGenerationId(entry.name))
        .map((entry) => entry.name);
    } catch {
      return [];
    }
  }
}
