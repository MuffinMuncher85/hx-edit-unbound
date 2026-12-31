// catalog.json on disk: BOM-tolerant reads, damaged-catalog safety and atomic replacement with a backup.

import {
  closeSync,
  copyFileSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";

import { isRecord, type UnknownRecord } from "../../domain/backend/catalog/catalogRecord";

export class CatalogError extends Error {
  /** Initializes the CatalogError instance and its dependencies. */
  constructor(message: string) {
    super(message);
    this.name = "CatalogError";
  }
}

/** Checks whether the value is a not found. */
function isNotFound(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
}

/** Describes the error. */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Implements the `unlinkQuiet` helper in the library catalog store module. */
function unlinkQuiet(path: string): void {
  try {
    unlinkSync(path);
  } catch {
    // Already gone is the normal case for the temporary writes this cleans up.
  }
}

export class LibraryCatalogStore {
  readonly folder: string;
  readonly catalogPath: string;
  readonly backupPath: string;

  /** Initializes the LibraryCatalogStore instance and its dependencies. */
  constructor(folder: string) {
    this.folder = folder;
    this.catalogPath = join(folder, "catalog.json");
    this.backupPath = join(folder, "catalog.json.bak");
  }

  /** nam_library._read: a missing catalog is empty; an unreadable one is not. */
  read(forWrite = false): UnknownRecord {
    let text: string;
    try {
      text = readFileSync(this.catalogPath, "utf8");
    } catch (error) {
      if (isNotFound(error)) return {};
      if (forWrite) {
        throw new CatalogError(
          `The NAM library catalog could not be read (${describeError(error)}). Nothing was changed.`,
        );
      }
      return {};
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch {
      parsed = undefined;
    }
    if (!isRecord(parsed)) {
      if (forWrite) {
        throw new CatalogError(
          `The NAM library catalog is damaged. Nothing was changed; restore ${basename(this.catalogPath)} ` +
            `from ${basename(this.backupPath)} in ${this.folder}.`,
        );
      }
      return {};
    }
    return parsed;
  }

  /** nam_library.catalog_problem: why the catalog cannot be read, or null. */
  problem(): string | null {
    let text: string;
    try {
      text = readFileSync(this.catalogPath, "utf8");
    } catch (error) {
      if (isNotFound(error)) return null;
      return `its list of captures could not be opened: ${describeError(error)}`;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch {
      parsed = undefined;
    }
    return isRecord(parsed) ? null : "its list of captures is damaged";
  }

  /** nam_library._write: replace the catalog atomically, keeping the previous one as a backup. */
  write(entries: UnknownRecord): void {
    mkdirSync(this.folder, { recursive: true });
    const temporary = join(this.folder, `catalog.${process.pid}.tmp`);
    try {
      writeFileSync(temporary, `${JSON.stringify(entries, null, 1)}\n`, "utf8");
      const handle = openSync(temporary, "r+");
      try {
        fsyncSync(handle);
      } finally {
        closeSync(handle);
      }
      if (existsSync(this.catalogPath)) copyFileSync(this.catalogPath, this.backupPath);
      renameSync(temporary, this.catalogPath);
    } finally {
      unlinkQuiet(temporary);
    }
  }
}
