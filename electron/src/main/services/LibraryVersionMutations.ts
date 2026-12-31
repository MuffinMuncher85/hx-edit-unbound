// Version records and files for the persistent NAM library: add, remove, defaults and originals.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  addVersionEntry,
  attachOriginalEntry,
  defaultVersionOf,
  makeVersionRecord,
  removeVersionEntry,
  setDefaultVersionEntry,
  type CatalogEntry,
  type VersionKey,
} from "../../domain/backend/library";
import { isRecord, type UnknownRecord } from "../../domain/backend/catalog/catalogRecord";
import type { LibraryCaptureFiles } from "./LibraryCaptureFiles";
import { localDate, sha256, unlinkQuiet } from "./LibraryFileUtils";

export interface VersionOptions {
  error?: unknown;
  converter?: string;
}

interface LibraryVersionMutationOptions {
  files: LibraryCaptureFiles;
  readCatalog: (forWrite?: boolean) => UnknownRecord;
  writeCatalog: (entries: UnknownRecord) => void;
  changed: () => void;
  now: () => Date;
}

export class LibraryVersionMutations {
  private readonly files: LibraryCaptureFiles;
  private readonly readCatalog: (forWrite?: boolean) => UnknownRecord;
  private readonly writeCatalog: (entries: UnknownRecord) => void;
  private readonly changed: () => void;
  private readonly now: () => Date;

  /** Initializes the LibraryVersionMutations instance and its dependencies. */
  constructor(options: LibraryVersionMutationOptions) {
    this.files = options.files;
    this.readCatalog = options.readCatalog;
    this.writeCatalog = options.writeCatalog;
    this.changed = options.changed;
    this.now = options.now;
  }

  /** Sets the default. */
  setDefault(identity: string, key: string | null | undefined): void {
    const entries = this.readCatalog(true);
    setDefaultVersionEntry(entries, identity, key);
    this.writeCatalog(entries);
    this.changed();
  }

  /** Implements the `defaultVersion` helper in the library version mutations module. */
  defaultVersion(identity: string): string {
    return defaultVersionOf(this.readCatalog()[identity]);
  }

  /** Adds the version. */
  addVersion(identity: string, key: string, made: string, options: VersionOptions = {}): VersionKey {
    const data = readFileSync(made);
    if (data.length === 0) throw new Error("The optimized version is empty");
    const target = this.files.versionPath(identity, key);
    const entries = this.readCatalog(true);
    const entry = entries[identity];
    if (!isRecord(entry)) throw new Error(identity);
    const originalAvailable = this.files.originalPath(identity, entry as CatalogEntry) !== null;
    const record = makeVersionRecord({
      added: localDate(this.now()),
      size: data.length,
      converter: options.converter,
      error: options.error,
    });
    addVersionEntry(entries, identity, key, record, originalAvailable);
    const temporary = `${target}.part`;
    writeFileSync(temporary, data);
    renameSync(temporary, target);
    this.writeCatalog(entries);
    this.changed();
    return key as VersionKey;
  }

  /** Removes the version. */
  removeVersion(identity: string, key: string): boolean {
    const target = this.files.versionPath(identity, key);
    const entries = this.readCatalog(true);
    if (!removeVersionEntry(entries, identity, key)) return false;
    this.writeCatalog(entries);
    unlinkQuiet(target);
    this.changed();
    return true;
  }

  /** nam_library.attach_original: keep the original .nam beside a kept WAV. */
  attachOriginal(identity: string, capturePath: string): string {
    const data = readFileSync(capturePath);
    const original = sha256(data);
    const entries = this.readCatalog(true);
    attachOriginalEntry(entries, identity, original);
    mkdirSync(this.files.folder, { recursive: true });
    const target = join(this.files.folder, `${original}.nam`);
    if (!existsSync(target)) {
      const temporary = `${target}.part`;
      writeFileSync(temporary, data);
      renameSync(temporary, target);
    }
    this.writeCatalog(entries);
    this.changed();
    return original;
  }
}
