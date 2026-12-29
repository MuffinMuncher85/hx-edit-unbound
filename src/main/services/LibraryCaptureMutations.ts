// Catalog and file mutations for NAM captures: add, edit metadata, pictures and removal.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import {
  UPLOADED_PATTERN,
  addCaptureEntry,
  dataGear,
  resetGearEntry,
  setIconEntry,
  setInstrumentEntry,
  updateCaptureEntry,
  versionFileName,
  isVersionKey,
  type CatalogEntry,
} from "../../domain/backend/library";
import { isRecord, type UnknownRecord } from "../../domain/backend/catalog/catalogRecord";
import type { LibraryCaptureFiles } from "./LibraryCaptureFiles";
import type { LibraryPictures } from "./LibraryPictures";
import { localDate, sha256, unlinkQuiet } from "./LibraryFileUtils";

export interface AddCaptureOptions {
  name?: string | null;
  gear?: string | null;
  source?: string;
  notify?: boolean;
}

interface LibraryCaptureMutationOptions {
  files: LibraryCaptureFiles;
  pictures: LibraryPictures;
  readCatalog: (forWrite?: boolean) => UnknownRecord;
  writeCatalog: (entries: UnknownRecord) => void;
  changed: () => void;
  isKnownIcon: (identity: string) => boolean;
  now: () => Date;
}

export class LibraryCaptureMutations {
  private readonly files: LibraryCaptureFiles;
  private readonly pictures: LibraryPictures;
  private readonly readCatalog: (forWrite?: boolean) => UnknownRecord;
  private readonly writeCatalog: (entries: UnknownRecord) => void;
  private readonly changed: () => void;
  private readonly isKnownIcon: (identity: string) => boolean;
  private readonly now: () => Date;

  /** Initializes the LibraryCaptureMutations instance and its dependencies. */
  constructor(options: LibraryCaptureMutationOptions) {
    this.files = options.files;
    this.pictures = options.pictures;
    this.readCatalog = options.readCatalog;
    this.writeCatalog = options.writeCatalog;
    this.changed = options.changed;
    this.isKnownIcon = options.isKnownIcon;
    this.now = options.now;
  }

  /** Implements the `add` operation. */
  add(capturePath: string, options: AddCaptureOptions = {}): { identity: string; isNew: boolean } {
    return this.addData(readFileSync(capturePath), basename(capturePath), options);
  }

  /** Adds the data. */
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
    mkdirSync(this.files.folder, { recursive: true });
    const capturePath = join(this.files.folder, `${identity}.nam`);
    if (!existsSync(capturePath)) writeFileSync(capturePath, data);
    this.writeCatalog(entries);
    if (options.notify !== false) this.changed();
    return { identity, isNew };
  }

  /** Implements the `update` operation. */
  update(identity: string, change: { gear?: string | null; name?: string | null }): void {
    const entries = this.readCatalog(true);
    updateCaptureEntry(entries, identity, change);
    this.writeCatalog(entries);
    this.changed();
  }

  /** Resets the gear. */
  resetGear(identity: string): void {
    const entries = this.readCatalog(true);
    resetGearEntry(entries, identity);
    this.writeCatalog(entries);
    this.changed();
  }

  /** Sets the instrument. */
  setInstrument(identity: string, instrument: string | null | undefined): void {
    const entries = this.readCatalog(true);
    setInstrumentEntry(entries, identity, instrument);
    this.writeCatalog(entries);
    this.changed();
  }

  /** Sets the icon. */
  setIcon(identity: string, icon: string | null | undefined): void {
    if (icon && !this.isKnownIcon(icon) && !this.pictures.has(icon)) throw new Error(`Unknown icon: ${icon}`);
    const entries = this.readCatalog(true);
    setIconEntry(entries, identity, icon);
    this.writeCatalog(entries);
    this.changed();
  }

  /** Adds the picture. */
  addPicture(data: Uint8Array): string {
    return this.pictures.add(data);
  }

  /** Removes the picture. */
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

  /** Implements the `uploadedPictures` helper in the library capture mutations module. */
  uploadedPictures(): string[] {
    return this.pictures.list();
  }

  /** Removes the version files. */
  private removeVersionFiles(identity: string, entry: CatalogEntry): void {
    if (!isRecord(entry.versions)) return;
    for (const key of Object.keys(entry.versions)) {
      if (isVersionKey(key)) unlinkQuiet(join(this.files.folder, versionFileName(identity, key)));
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
    const source = this.files.sourcePath(identity, entry).path;
    const original = (entry.format ?? ".nam") === ".wav" ? this.files.originalPath(identity, entry) : null;
    this.writeCatalog(entries);
    unlinkQuiet(source);
    if (original) unlinkQuiet(original);
    this.removeVersionFiles(identity, entry);
    this.changed();
  }
}
