// Safe paths for a library's kept capture and version files, and the export destination checks.

import { lstatSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { isCaptureIdentity, isVersionKey, versionFileName, type CatalogEntry } from "../../domain/backend/library";

/** Returns the real path. */
export function realPath(target: string): string {
  try {
    return realpathSync(target);
  } catch {
    return resolve(target);
  }
}

/** Checks whether the value is a symlink. */
export function isSymlink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

/** Checks whether the value is a file not symlink. */
function isFileNotSymlink(path: string): boolean {
  try {
    const status = lstatSync(path);
    return status.isFile() && !status.isSymbolicLink();
  } catch {
    return false;
  }
}

export class LibraryCaptureFiles {
  readonly folder: string;

  /** Initializes the LibraryCaptureFiles instance and its dependencies. */
  constructor(folder: string) {
    this.folder = folder;
  }

  /** nam_library._source: validate the identity/format and return the kept capture's path. */
  sourcePath(identity: string, entry: CatalogEntry): { path: string; extension: ".nam" | ".wav" } {
    if (!isCaptureIdentity(identity)) throw new Error("Invalid local capture identity");
    const extension = entry.format ?? ".nam";
    if (extension !== ".nam" && extension !== ".wav") throw new Error("Unsupported local capture format");
    const path = join(this.folder, `${identity}${extension}`);
    if (isSymlink(path) || realPath(dirname(path)) !== realPath(this.folder)) {
      throw new Error("Local capture path changed");
    }
    return { path, extension };
  }

  /** nam_library.original_path: the capture's original .nam, or null when there is none. */
  originalPath(identity: string, entry: CatalogEntry): string | null {
    if ((entry.format ?? ".nam") === ".nam") {
      try {
        return this.sourcePath(identity, entry).path;
      } catch {
        return null;
      }
    }
    const original = entry.original;
    if (!isCaptureIdentity(original)) return null;
    const path = join(this.folder, `${original}.nam`);
    return isFileNotSymlink(path) ? path : null;
  }

  /** nam_library.version_path: where a kept version lives (it may not exist yet). */
  versionPath(identity: string, key: string): string {
    if (!isVersionKey(key)) throw new Error(`Unknown version: ${key}`);
    this.sourcePath(identity, { format: ".nam" });
    return join(this.folder, versionFileName(identity, key));
  }
}

/** Exports the destination. */
export function exportDestination(directory: string, fileName: string): string {
  const folder = realPath(directory);
  const destination = join(folder, fileName);
  if (isSymlink(destination) || dirname(resolve(destination)) !== folder) {
    throw new Error("Local capture export path changed");
  }
  return destination;
}
