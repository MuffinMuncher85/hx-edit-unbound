// Pinned Art-pack archive extraction and atomic folder replacement.

import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";

import { openPromise, type Entry, type ZipFile } from "yauzl";

class PackStopped extends Error {}

/** Implements the `pngParts` helper in the floor pack archive module. */
function pngParts(name: string, inside: readonly string[]): string[] | null {
  const normalized = name.replace(/\\/g, "/");
  const parts = normalized.split("/").filter(Boolean);
  if (normalized.endsWith("/") || !normalized.toLowerCase().endsWith(".png")) return null;
  if (parts.includes("..") || normalized.startsWith("/")) return null;
  if (parts.slice(0, -1).join("/") !== inside.join("/")) return null;
  return parts;
}

/** Writes the entry. */
async function writeEntry(zip: ZipFile, entry: Entry, staging: string, parts: string[]): Promise<void> {
  await pipeline(await zip.openReadStreamPromise(entry), createWriteStream(join(staging, parts.at(-1)!)));
}

/** Verifies the captures. */
function verifyCaptures(staging: string, captureIcons: (() => readonly string[]) | undefined): void {
  const found = new Set(readdirSync(staging).filter((name) => name.endsWith(".png")));
  const missing = (captureIcons?.() ?? []).filter((id) => !found.has(`${id}.png`));
  if (missing.length) throw new Error("The capture pictures came out incomplete. Try again.");
}

/** Reads the entries. */
async function readEntries(
  zip: ZipFile,
  staging: string,
  inside: readonly string[],
  stopped: () => boolean,
): Promise<number> {
  let count = 0;
  for await (const entry of zip.eachEntry()) {
    if (stopped()) throw new PackStopped();
    const parts = pngParts(entry.fileName, inside);
    if (!parts) continue;
    await writeEntry(zip, entry, staging, parts);
    count += 1;
  }
  return count;
}

/** Extracts the art pack. */
export async function extractArtPack(
  zipPath: string,
  staging: string,
  inside: readonly string[],
  variant: string,
  captureIcons: (() => readonly string[]) | undefined,
  stopped: () => boolean,
): Promise<number> {
  removePath(staging);
  mkdirSync(staging, { recursive: true });
  const zip = await openPromise(zipPath, { lazyEntries: true, validateEntrySizes: true, autoClose: true });
  let count = 0;
  try {
    count = await readEntries(zip, staging, inside, stopped);
  } finally {
    zip.close();
  }
  if (count === 0) throw new Error(`The pack has no pictures in ${inside.join("/")}.`);
  if (variant === "captures") verifyCaptures(staging, captureIcons);
  return count;
}

/** Installs the art pack. */
export function installArtPack(staging: string, target: string): void {
  const previous = `${target}.old`;
  removePath(previous);
  if (existsSync(target)) renameSync(target, previous);
  try {
    renameSync(staging, target);
  } catch (error) {
    if (existsSync(previous)) renameSync(previous, target);
    throw error;
  }
  removePath(previous);
}

/** Removes the path. */
export function removePath(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true });
  } catch {
    // A previous pack is left in place when its replacement cannot be cleaned up yet.
  }
}
