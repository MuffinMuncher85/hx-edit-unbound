// Filesystem-backed persistent NAM library: catalog.json, capture/version files and uploaded pictures.
// Domain rules live in src/domain/backend/library; this class only reads, writes and reports.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import {
  UPLOADED_PATTERN,
  VERSIONS,
  VERSION_PAYLOAD_PATTERN,
  addCaptureEntry,
  addVersionEntry,
  attachOriginalEntry,
  dataGear,
  decorateEntry,
  defaultVersionOf,
  isPendingSlot,
  isVersionKey,
  makeVersionRecord,
  removeVersionEntry,
  resetGearEntry,
  setDefaultVersionEntry,
  setIconEntry,
  setInstrumentEntry,
  updateCaptureEntry,
  validateSlotInventory,
  versionFileName,
  type CatalogEntry,
  type SlotInventory,
  type VersionKey,
} from "../../domain/backend/library";
import { isRecord, type UnknownRecord } from "../../domain/backend/catalog/catalogRecord";
import { LibraryCatalogStore } from "./LibraryCatalogStore";
import { LibraryCaptureFiles } from "./LibraryCaptureFiles";
import { LibraryExports } from "./LibraryExports";
import { LibraryPictures } from "./LibraryPictures";

export { CatalogError } from "./LibraryCatalogStore";

export interface LibraryRepositoryOptions {
  now?: () => Date;
  /** Built-in picture ids, e.g. from icons.json; uploaded ids are checked on disk. */
  isKnownIcon?: (identity: string) => boolean;
  /** The Floor payload inspector is deferred; callers that have one can verify kept WAV exports. */
  inspectWavPayload?: (data: Uint8Array) => { contentId: string; kind: string };
}

export interface AddCaptureOptions {
  name?: string | null;
  gear?: string | null;
  source?: string;
  notify?: boolean;
}

export interface VersionOptions {
  error?: unknown;
  converter?: string;
}

function sha256(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

function localDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function unlinkQuiet(path: string): void {
  try {
    unlinkSync(path);
  } catch {
    // Already gone is the normal case for the temporary writes this cleans up.
  }
}

function defaultSlotInventory(): SlotInventory {
  return { generation: -1, state: "unverified", entries: [], remembered: new Set() };
}

interface StoredPayload {
  key: VersionKey;
  payload: string;
}

export class LibraryRepository {
  readonly folder: string;
  readonly catalogPath: string;
  readonly backupPath: string;
  readonly pictures: LibraryPictures;
  private readonly catalog: LibraryCatalogStore;
  private readonly files: LibraryCaptureFiles;
  private readonly exports: LibraryExports;
  private readonly now: () => Date;
  private readonly isKnownIcon: (identity: string) => boolean;
  private slotInventory = defaultSlotInventory();
  private readonly payloadIndex = new Map<string, Set<string>>();
  private readonly pendingSlots = new Map<number, string>();
  private readonly listeners = new Set<() => void>();

  constructor(folder: string, options: LibraryRepositoryOptions = {}) {
    this.folder = folder;
    this.catalog = new LibraryCatalogStore(folder);
    this.catalogPath = this.catalog.catalogPath;
    this.backupPath = this.catalog.backupPath;
    this.files = new LibraryCaptureFiles(folder);
    this.pictures = new LibraryPictures(folder);
    this.exports = new LibraryExports(this.files, {
      entries: () => this.entries(),
      inspectWavPayload: options.inspectWavPayload,
    });
    this.now = options.now ?? (() => new Date());
    this.isKnownIcon = options.isKnownIcon ?? ((identity) => !UPLOADED_PATTERN.test(identity));
  }

  subscribe(callback: () => void): () => void {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  }

  changed(): void {
    for (const callback of [...this.listeners]) {
      try {
        callback();
      } catch {
        // A closed presentation must not undo a successfully kept capture.
      }
    }
  }

  readCatalog(forWrite = false): UnknownRecord {
    return this.catalog.read(forWrite);
  }
  catalogProblem(): string | null {
    return this.catalog.problem();
  }
  writeCatalog(entries: UnknownRecord): void {
    this.catalog.write(entries);
  }

  private storedPayload(key: string, version: unknown): StoredPayload | null {
    if (!isVersionKey(key) || VERSIONS[key].extension !== ".nam" || !isRecord(version)) return null;
    const payload = version["payload"];
    return typeof payload === "string" && VERSION_PAYLOAD_PATTERN.test(payload) ? { key, payload } : null;
  }

  private collectVersionPayloads(
    identity: string,
    versions: UnknownRecord,
    found: Map<string, { identity: string; key: VersionKey }>,
  ): void {
    for (const [key, version] of Object.entries(versions)) {
      const stored = this.storedPayload(key, version);
      if (stored) found.set(stored.payload, { identity, key: stored.key });
    }
  }

  private versionPayloads(catalog: UnknownRecord): Map<string, { identity: string; key: VersionKey }> {
    const found = new Map<string, { identity: string; key: VersionKey }>();
    for (const [identity, value] of Object.entries(catalog)) {
      if (!isRecord(value)) continue;
      const versions = isRecord(value["versions"]) ? value["versions"] : {};
      this.collectVersionPayloads(identity, versions, found);
    }
    return found;
  }

  private decorationFor(
    identity: string,
    entry: CatalogEntry,
    versionPayloads: ReadonlyMap<string, { identity: string; key: VersionKey }>,
  ): Parameters<typeof decorateEntry>[2] {
    return {
      originalAvailable: (entry.format ?? ".nam") === ".nam" || this.originalPath(identity, entry) !== null,
      payloads: this.payloadIndex.get(identity),
      versionPayloads,
      slotInventory: this.slotInventory,
      pendingSlots: this.pendingSlots,
    };
  }

  /** nam_library.entries: catalog entries decorated with versions, quality and slot evidence. */
  entries(): Record<string, CatalogEntry> {
    const catalog = this.readCatalog();
    const versionPayloads = this.versionPayloads(catalog);
    const result: Record<string, CatalogEntry> = {};
    for (const [identity, value] of Object.entries(catalog)) {
      if (!isRecord(value)) continue;
      const entry = value as CatalogEntry;
      result[identity] = decorateEntry(identity, entry, this.decorationFor(identity, entry, versionPayloads));
    }
    return result;
  }

  sourcePath(identity: string, entry: CatalogEntry): { path: string; extension: ".nam" | ".wav" } {
    return this.files.sourcePath(identity, entry);
  }

  originalPath(identity: string, entry?: CatalogEntry): string | null {
    if (entry) return this.files.originalPath(identity, entry);
    const value = this.readCatalog()[identity];
    return isRecord(value) ? this.files.originalPath(identity, value as CatalogEntry) : null;
  }

  versionPath(identity: string, key: string): string {
    return this.files.versionPath(identity, key);
  }

  add(capturePath: string, options: AddCaptureOptions = {}): { identity: string; isNew: boolean } {
    return this.addData(readFileSync(capturePath), basename(capturePath), options);
  }

  addData(data: Uint8Array, fileName: string, options: AddCaptureOptions = {}): { identity: string; isNew: boolean } {
    const identity = sha256(data);
    const entries = this.readCatalog(true);
    const { isNew } = addCaptureEntry(entries, {
      identity,
      fileName,
      dataGear: dataGear(data),
      name: options.name,
      gear: options.gear,
      source: options.source,
      date: localDate(this.now()),
    });
    mkdirSync(this.folder, { recursive: true });
    const capturePath = join(this.folder, `${identity}.nam`);
    if (!existsSync(capturePath)) writeFileSync(capturePath, data);
    this.writeCatalog(entries);
    if (options.notify !== false) this.changed();
    return { identity, isNew };
  }

  update(identity: string, change: { gear?: string | null; name?: string | null }): void {
    const entries = this.readCatalog(true);
    updateCaptureEntry(entries, identity, change);
    this.writeCatalog(entries);
    this.changed();
  }

  resetGear(identity: string): void {
    const entries = this.readCatalog(true);
    resetGearEntry(entries, identity);
    this.writeCatalog(entries);
    this.changed();
  }

  setInstrument(identity: string, instrument: string | null | undefined): void {
    const entries = this.readCatalog(true);
    setInstrumentEntry(entries, identity, instrument);
    this.writeCatalog(entries);
    this.changed();
  }

  setIcon(identity: string, icon: string | null | undefined): void {
    if (icon && !this.isKnownIcon(icon) && !this.pictures.has(icon)) throw new Error(`Unknown icon: ${icon}`);
    const entries = this.readCatalog(true);
    setIconEntry(entries, identity, icon);
    this.writeCatalog(entries);
    this.changed();
  }

  addPicture(data: Uint8Array): string {
    return this.pictures.add(data);
  }

  removePicture(identity: string): number {
    if (!UPLOADED_PATTERN.test(identity)) throw new Error("Only uploaded icons can be deleted.");
    const entries = this.readCatalog(true);
    let users = 0;
    for (const value of Object.values(entries)) {
      if (!isRecord(value) || value["icon"] !== identity) continue;
      delete value["icon"];
      users += 1;
    }
    if (users > 0) this.writeCatalog(entries);
    this.pictures.remove(identity);
    this.changed();
    return users;
  }

  uploadedPictures(): string[] {
    return this.pictures.list();
  }

  /** nam_library.set_slot_inventory: consume the observer's accepted, atomic view. */
  setSlotInventory(value: unknown): boolean {
    const inventory = validateSlotInventory(value);
    if (!inventory || inventory.generation < this.slotInventory.generation) return false;
    this.slotInventory = inventory;
    if (inventory.state !== "refreshing") this.pendingSlots.clear();
    this.changed();
    return true;
  }

  /** nam_library.mark_pending: acknowledge a permanent import (amber is not readback proof). */
  markPending(identity: string, slot: unknown): boolean {
    if (!isPendingSlot(slot)) return false;
    if (!Object.prototype.hasOwnProperty.call(this.readCatalog(), identity)) return false;
    this.pendingSlots.set(slot, identity);
    this.changed();
    return true;
  }

  /** In-memory payload evidence; inspecting the converted WAV is left to the caller. */
  registerPayloadId(identity: string, payload: string): void {
    if (!Object.prototype.hasOwnProperty.call(this.readCatalog(), identity)) {
      throw new Error("Library capture identity changed");
    }
    const payloads = this.payloadIndex.get(identity) ?? new Set<string>();
    payloads.add(payload);
    this.payloadIndex.set(identity, payloads);
    this.changed();
  }

  setDefault(identity: string, key: string | null | undefined): void {
    const entries = this.readCatalog(true);
    setDefaultVersionEntry(entries, identity, key);
    this.writeCatalog(entries);
    this.changed();
  }

  defaultVersion(identity: string): string {
    return defaultVersionOf(this.readCatalog()[identity]);
  }

  addVersion(identity: string, key: string, made: string, options: VersionOptions = {}): VersionKey {
    const data = readFileSync(made);
    if (data.length === 0) throw new Error("The optimized version is empty");
    const target = this.versionPath(identity, key);
    const entries = this.readCatalog(true);
    const entry = entries[identity];
    if (!isRecord(entry)) throw new Error(identity);
    const originalAvailable = this.originalPath(identity, entry as CatalogEntry) !== null;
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

  removeVersion(identity: string, key: string): boolean {
    const target = this.versionPath(identity, key);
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
    mkdirSync(this.folder, { recursive: true });
    const target = join(this.folder, `${original}.nam`);
    if (!existsSync(target)) {
      const temporary = `${target}.part`;
      writeFileSync(temporary, data);
      renameSync(temporary, target);
    }
    this.writeCatalog(entries);
    this.changed();
    return original;
  }

  private removeVersionFiles(identity: string, entry: CatalogEntry): void {
    if (!isRecord(entry.versions)) return;
    for (const key of Object.keys(entry.versions)) {
      if (isVersionKey(key)) unlinkQuiet(join(this.folder, versionFileName(identity, key)));
    }
  }

  /** nam_library.remove: catalog first, then the files it names. */
  remove(identity: string): void {
    const entries = this.readCatalog(true);
    const value = entries[identity];
    if (value === undefined) {
      this.changed();
      return;
    }
    delete entries[identity];
    if (!isRecord(value)) {
      this.writeCatalog(entries);
      this.changed();
      return;
    }
    const entry = value as CatalogEntry;
    const source = this.sourcePath(identity, entry).path;
    const original = (entry.format ?? ".nam") === ".wav" ? this.originalPath(identity, entry) : null;
    this.writeCatalog(entries);
    unlinkQuiet(source);
    if (original) unlinkQuiet(original);
    this.removeVersionFiles(identity, entry);
    this.changed();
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
