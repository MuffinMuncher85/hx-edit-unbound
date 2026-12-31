// Copy a kept capture or version for HX Edit under its readable User IR name (nam_library.export*).

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

import {
  VERSIONS,
  isVersionKey,
  isValidExportName,
  slotNames,
  versionExportName,
  type CatalogEntry,
} from "../../domain/backend/library";
import { exportDestination, realPath, type LibraryCaptureFiles } from "./LibraryCaptureFiles";

export interface LibraryExportsOptions {
  entries: () => Record<string, CatalogEntry>;
  inspectWavPayload?: (data: Uint8Array) => { contentId: string; kind: string };
}

/** Implements the `sha256` helper in the library exports module. */
function sha256(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

export class LibraryExports {
  private readonly entries: () => Record<string, CatalogEntry>;
  private readonly inspectWavPayload?: (data: Uint8Array) => { contentId: string; kind: string };

  /** Initializes the LibraryExports instance and its dependencies. */
  constructor(
    private readonly files: LibraryCaptureFiles,
    options: LibraryExportsOptions,
  ) {
    this.entries = options.entries;
    this.inspectWavPayload = options.inspectWavPayload;
  }

  /** nam_library.export: copy a capture under its readable User IR name. */
  exportCapture(identity: string, directory: string, original = false): string {
    const entries = this.entries();
    const entry = entries[identity];
    if (!entry) throw new Error(identity);
    let source = this.files.sourcePath(identity, entry);
    let expected = identity;
    if (original && source.extension === ".wav") {
      const originalPath = this.files.originalPath(identity, entry);
      if (originalPath === null) throw new Error("This capture has no original .nam");
      source = { path: originalPath, extension: ".nam" };
      expected = typeof entry.original === "string" ? entry.original : identity;
    }
    const name = slotNames(entries)[identity];
    if (!isValidExportName(name)) throw new Error("Local capture export name is not a filename");
    const destination = exportDestination(directory, name + source.extension);
    const raw = readFileSync(source.path);
    this.verify(source.extension, raw, expected, identity);
    mkdirSync(realPath(directory), { recursive: true });
    writeFileSync(destination, raw);
    return destination;
  }

  /** nam_library.export_version: copy a kept version for HX Edit under its tagged name. */
  exportVersion(identity: string, key: string, directory: string): string {
    const source = this.files.versionPath(identity, key);
    const entries = this.entries();
    if (!entries[identity]) throw new Error(identity);
    if (!isVersionKey(key)) throw new Error(`Unknown version: ${key}`);
    const name = versionExportName(entries, identity, key);
    const destination = exportDestination(directory, name + VERSIONS[key].extension);
    const raw = readFileSync(source);
    mkdirSync(realPath(directory), { recursive: true });
    writeFileSync(destination, raw);
    return destination;
  }

  /** Implements the `verify` operation. */
  private verify(extension: ".nam" | ".wav", raw: Uint8Array, expected: string, identity: string): void {
    if (extension === ".wav") {
      if (!this.inspectWavPayload) return;
      const inspected = this.inspectWavPayload(raw);
      if (inspected.kind !== "nam" || inspected.contentId !== identity) {
        throw new Error("Kept WAV no longer matches its library identity");
      }
      return;
    }
    if (sha256(raw) !== expected) throw new Error("Kept NAM no longer matches its library identity");
  }
}
