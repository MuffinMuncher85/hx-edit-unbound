// Filesystem-backed persistent NAM library: catalog.json, capture/version files and uploaded pictures.
// Domain rules live in src/domain/backend/library; this class only reads, writes and reports.

import { UPLOADED_PATTERN, type CatalogEntry, type VersionKey } from "../../domain/backend/library";
import { isRecord, type UnknownRecord } from "../../domain/backend/catalog/catalogRecord";
import { LibraryCaptureFiles } from "./LibraryCaptureFiles";
import { LibraryCaptureMutations, type AddCaptureOptions } from "./LibraryCaptureMutations";
import { LibraryCatalogStore } from "./LibraryCatalogStore";
import { LibraryEntryState } from "./LibraryEntryState";
import { LibraryExports } from "./LibraryExports";
import { LibraryPictures } from "./LibraryPictures";
import { LibraryVersionMutations, type VersionOptions } from "./LibraryVersionMutations";

export { CatalogError } from "./LibraryCatalogStore";
export type { AddCaptureOptions } from "./LibraryCaptureMutations";
export type { VersionOptions } from "./LibraryVersionMutations";

export interface LibraryRepositoryOptions {
  now?: () => Date;
  /** Built-in picture ids, e.g. from icons.json; uploaded ids are checked on disk. */
  isKnownIcon?: (identity: string) => boolean;
  /** The Floor payload inspector is deferred; callers that have one can verify kept WAV exports. */
  inspectWavPayload?: (data: Uint8Array) => { contentId: string; kind: string };
}

export class LibraryRepository {
  readonly folder: string;
  readonly catalogPath: string;
  readonly backupPath: string;
  readonly pictures: LibraryPictures;
  private readonly catalog: LibraryCatalogStore;
  private readonly files: LibraryCaptureFiles;
  private readonly exports: LibraryExports;
  private readonly entryState: LibraryEntryState;
  private readonly captures: LibraryCaptureMutations;
  private readonly versions: LibraryVersionMutations;
  private readonly listeners = new Set<() => void>();

  /** Initializes the LibraryRepository instance and its dependencies. */
  constructor(folder: string, options: LibraryRepositoryOptions = {}) {
    this.folder = folder;
    this.catalog = new LibraryCatalogStore(folder);
    this.catalogPath = this.catalog.catalogPath;
    this.backupPath = this.catalog.backupPath;
    this.files = new LibraryCaptureFiles(folder);
    this.pictures = new LibraryPictures(folder);
    this.exports = new LibraryExports(this.files, {
      /** Implements the `entries` helper in the library repository module. */
      entries: () => this.entries(),
      inspectWavPayload: options.inspectWavPayload,
    });
    this.entryState = new LibraryEntryState({
      /** Reads the catalog. */
      readCatalog: () => this.readCatalog(),
      /** Returns the original path. */
      originalPath: (identity, entry) => this.files.originalPath(identity, entry),
      /** Implements the `changed` helper in the library repository module. */
      changed: () => this.changed(),
    });
    const mutationOptions = {
      files: this.files,
      /** Reads the catalog. */
      readCatalog: (forWrite?: boolean) => this.readCatalog(forWrite),
      /** Writes the catalog. */
      writeCatalog: (entries: UnknownRecord) => this.writeCatalog(entries),
      /** Implements the `changed` helper in the library repository module. */
      changed: () => this.changed(),
      now: options.now ?? (() => new Date()),
    };
    this.captures = new LibraryCaptureMutations({
      ...mutationOptions,
      pictures: this.pictures,
      isKnownIcon: options.isKnownIcon ?? ((identity) => !UPLOADED_PATTERN.test(identity)),
    });
    this.versions = new LibraryVersionMutations(mutationOptions);
  }

  /** Implements the `subscribe` helper in the library repository module. */
  subscribe(callback: () => void): () => void {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  }

  /** Implements the `changed` helper in the library repository module. */
  changed(): void {
    for (const callback of [...this.listeners]) {
      try {
        callback();
      } catch {
        // A closed presentation must not undo a successfully kept capture.
      }
    }
  }

  /** Reads the catalog. */
  readCatalog(forWrite = false): UnknownRecord {
    return this.catalog.read(forWrite);
  }
  /** Implements the `catalogProblem` helper in the library repository module. */
  catalogProblem(): string | null {
    return this.catalog.problem();
  }
  /** Writes the catalog. */
  writeCatalog(entries: UnknownRecord): void {
    this.catalog.write(entries);
  }

  /** nam_library.entries: catalog entries decorated with versions, quality and slot evidence. */
  entries(): Record<string, CatalogEntry> {
    return this.entryState.entries();
  }

  /** Returns the source path. */
  sourcePath(identity: string, entry: CatalogEntry): { path: string; extension: ".nam" | ".wav" } {
    return this.files.sourcePath(identity, entry);
  }

  /** Returns the original path. */
  originalPath(identity: string, entry?: CatalogEntry): string | null {
    if (entry) return this.files.originalPath(identity, entry);
    const value = this.readCatalog()[identity];
    return isRecord(value) ? this.files.originalPath(identity, value as CatalogEntry) : null;
  }

  /** Returns the version path. */
  versionPath(identity: string, key: string): string {
    return this.files.versionPath(identity, key);
  }

  /** Implements the `add` operation. */
  add(capturePath: string, options: AddCaptureOptions = {}): { identity: string; isNew: boolean } {
    return this.captures.add(capturePath, options);
  }

  /** Adds the data. */
  addData(data: Uint8Array, fileName: string, options: AddCaptureOptions = {}): { identity: string; isNew: boolean } {
    return this.captures.addData(data, fileName, options);
  }

  /** Implements the `update` operation. */
  update(identity: string, change: { gear?: string | null; name?: string | null }): void {
    this.captures.update(identity, change);
  }

  /** Resets the gear. */
  resetGear(identity: string): void {
    this.captures.resetGear(identity);
  }

  /** Sets the instrument. */
  setInstrument(identity: string, instrument: string | null | undefined): void {
    this.captures.setInstrument(identity, instrument);
  }

  /** Sets the icon. */
  setIcon(identity: string, icon: string | null | undefined): void {
    this.captures.setIcon(identity, icon);
  }

  /** Adds the picture. */
  addPicture(data: Uint8Array): string {
    return this.captures.addPicture(data);
  }

  /** Removes the picture. */
  removePicture(identity: string): number {
    return this.captures.removePicture(identity);
  }

  /** Implements the `uploadedPictures` helper in the library repository module. */
  uploadedPictures(): string[] {
    return this.captures.uploadedPictures();
  }

  /** nam_library.set_slot_inventory: consume the observer's accepted, atomic view. */
  setSlotInventory(value: unknown): boolean {
    return this.entryState.setSlotInventory(value);
  }

  /** nam_library.mark_pending: acknowledge a permanent import (amber is not readback proof). */
  markPending(identity: string, slot: unknown): boolean {
    return this.entryState.markPending(identity, slot);
  }

  /** In-memory payload evidence; inspecting the converted WAV is left to the caller. */
  registerPayloadId(identity: string, payload: string): void {
    this.entryState.registerPayloadId(identity, payload);
  }

  /** Sets the default. */
  setDefault(identity: string, key: string | null | undefined): void {
    this.versions.setDefault(identity, key);
  }

  /** Implements the `defaultVersion` helper in the library repository module. */
  defaultVersion(identity: string): string {
    return this.versions.defaultVersion(identity);
  }

  /** Adds the version. */
  addVersion(identity: string, key: string, made: string, options: VersionOptions = {}): VersionKey {
    return this.versions.addVersion(identity, key, made, options);
  }

  /** Removes the version. */
  removeVersion(identity: string, key: string): boolean {
    return this.versions.removeVersion(identity, key);
  }

  /** nam_library.attach_original: keep the original .nam beside a kept WAV. */
  attachOriginal(identity: string, capturePath: string): string {
    return this.versions.attachOriginal(identity, capturePath);
  }

  /** nam_library.remove: catalog first, then the files it names. */
  remove(identity: string): void {
    this.captures.remove(identity);
  }

  /** nam_library.export: copy a capture under its readable User IR name. */
  export(identity: string, directory: string, original = false): string {
    return this.exports.exportCapture(identity, directory, original);
  }

  /** nam_library.export_version: copy a kept version for HX Edit under its tagged name. */
  exportVersion(identity: string, key: string, directory: string): string {
    return this.exports.exportVersion(identity, key, directory);
  }
}
