// Uploaded NAM capture pictures on disk (nam_library.add_picture/uploaded_pictures).

import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { MAX_PICTURE, PICTURE_FILE_LIMIT, UPLOADED_PATTERN } from "../../domain/backend/library/constants";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Checks the `hasPngHeader` condition. */
function hasPngHeader(data: Uint8Array): boolean {
  if (data.length < 24) return false;
  if (PNG_SIGNATURE.some((byte, index) => data[index] !== byte)) return false;
  return data[12] === 0x49 && data[13] === 0x48 && data[14] === 0x44 && data[15] === 0x52;
}

/** Implements the `pictureSize` helper in the library pictures module. */
function pictureSize(data: Uint8Array): { width: number; height: number } {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return { width: view.getUint32(16, false), height: view.getUint32(20, false) };
}

export class LibraryPictures {
  readonly folder: string;

  /** Initializes the LibraryPictures instance and its dependencies. */
  constructor(folder: string) {
    this.folder = join(folder, "pictures");
  }

  /** Implements the `path` helper in the library pictures module. */
  path(identity: string): string {
    return join(this.folder, `${identity}.png`);
  }

  /** Implements the `has` operation. */
  has(identity: string): boolean {
    return UPLOADED_PATTERN.test(identity) && existsSync(this.path(identity));
  }

  /** nam_library.add_picture: validate the PNG, keep it once under its content-derived id. */
  add(data: Uint8Array): string {
    if (data.length > PICTURE_FILE_LIMIT || !hasPngHeader(data)) {
      throw new Error("The picture must be a PNG made by the library window.");
    }
    const { width, height } = pictureSize(data);
    if (!(width > 0 && width <= MAX_PICTURE && height > 0 && height <= MAX_PICTURE)) {
      throw new Error(`The picture must be at most ${MAX_PICTURE} pixels a side.`);
    }
    const identity = `u_${createHash("sha256").update(data).digest("hex").slice(0, 16)}`;
    const target = this.path(identity);
    if (!existsSync(target)) {
      mkdirSync(this.folder, { recursive: true });
      const temporary = `${target}.part`;
      writeFileSync(temporary, data);
      renameSync(temporary, target);
    }
    return identity;
  }

  /** nam_library.uploaded_pictures: kept upload ids, oldest first. */
  list(): string[] {
    try {
      const names = readdirSync(this.folder)
        .filter((name) => name.endsWith(".png") && UPLOADED_PATTERN.test(name.slice(0, -4)))
        .map((name) => {
          const stamp = statSync(join(this.folder, name));
          return { id: name.slice(0, -4), mtime: stamp.mtimeMs, name };
        });
      names.sort(
        (left, right) => left.mtime - right.mtime || (left.name < right.name ? -1 : left.name > right.name ? 1 : 0),
      );
      return names.map((item) => item.id);
    } catch {
      return [];
    }
  }

  /** Implements the `remove` operation. */
  remove(identity: string): void {
    if (!UPLOADED_PATTERN.test(identity)) throw new Error("Only uploaded icons can be deleted.");
    const target = this.path(identity);
    try {
      unlinkSync(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }

  /** Implements the `read` operation. */
  read(identity: string): Uint8Array | null {
    try {
      return readFileSync(this.path(identity));
    } catch {
      return null;
    }
  }
}
