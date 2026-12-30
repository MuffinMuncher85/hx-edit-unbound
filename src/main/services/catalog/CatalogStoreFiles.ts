// Small filesystem helpers shared by the managed catalog store and importer: digests, atomic JSON writes,
// generation identifier validation and active-state parsing.

import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { CATALOG_STATE_SCHEMA_VERSION } from "../../../domain/backend/catalog/catalogManifest";
import type { ActiveCatalogState } from "./CatalogStoreState";

/** Safe, visible identifier used both for a generation directory and for state values. */
export function isValidGenerationId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value);
}

/** SHA-256 of a byte buffer as lowercase hex. */
export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Write a JSON file atomically (temporary sibling then rename) so a crash never leaves a truncated file. */
export async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    await fs.writeFile(temporary, JSON.stringify(value, null, 2), "utf8");
    await fs.rename(temporary, file);
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

/** Parse `state.json` text; a missing file is "no managed catalog", malformed or unsupported is an error. */
export function parseActiveState(text: string | null): { state: ActiveCatalogState | null; error: string | null } {
  if (text === null) return { state: null, error: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { state: null, error: "The managed catalog state is not valid JSON." };
  }
  const state = parsed as Partial<ActiveCatalogState> | null;
  if (!state || typeof state !== "object" || state.schemaVersion !== CATALOG_STATE_SCHEMA_VERSION) {
    return { state: null, error: "The managed catalog state uses an unsupported schema version." };
  }
  if (!isValidGenerationId(state.activeGeneration)) {
    return { state: null, error: "The managed catalog state does not name a valid active generation." };
  }
  if (state.pendingRestartGeneration !== undefined && !isValidGenerationId(state.pendingRestartGeneration)) {
    return { state: null, error: "The managed catalog state names an invalid pending generation." };
  }
  return {
    state: {
      schemaVersion: state.schemaVersion,
      activeGeneration: state.activeGeneration,
      ...(state.pendingRestartGeneration ? { pendingRestartGeneration: state.pendingRestartGeneration } : {}),
    },
    error: null,
  };
}
