// Atomic whole-file replacements for the backend's small JSON and byte stores. Every write goes to a temporary
// file in the destination's folder and is then moved into place, so a crash or full disk keeps the previous file.

import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import { basename, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export interface AtomicWriteOptions {
  retries?: number;
  retryDelayMs?: number;
}

export interface AtomicJsonOptions extends AtomicWriteOptions {
  indent?: number;
  sortKeys?: boolean;
}

/** Checks whether the value is a permission error. */
function isPermissionError(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    ["EACCES", "EPERM"].includes(String((error as NodeJS.ErrnoException).code || ""))
  );
}

/** Implements the `retryingRename` helper in the atomic file module. */
async function retryingRename(from: string, to: string, retries: number, retryDelayMs: number): Promise<void> {
  try {
    await fs.rename(from, to);
  } catch (error) {
    if (!isPermissionError(error) || retries <= 0) throw error;
    if (retryDelayMs > 0) await delay(retryDelayMs);
    await retryingRename(from, to, retries - 1, retryDelayMs);
  }
}

/** Writes the bytes atomic. */
export async function writeBytesAtomic(
  path: string,
  data: Uint8Array,
  options: AtomicWriteOptions = {},
): Promise<void> {
  const folder = dirname(path);
  await fs.mkdir(folder, { recursive: true });
  const temporary = join(folder, "." + basename(path) + "." + randomUUID() + ".tmp");
  try {
    await fs.writeFile(temporary, data);
    await retryingRename(temporary, path, options.retries ?? 0, options.retryDelayMs ?? 0);
  } finally {
    await fs.rm(temporary, { force: true }).catch(() => undefined);
  }
}

/** Writes the text atomic. */
export async function writeTextAtomic(path: string, text: string, options: AtomicWriteOptions = {}): Promise<void> {
  await writeBytesAtomic(path, new TextEncoder().encode(text), options);
}

/** Returns the sorted value. */
function sortedValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedValue);
  if (!value || typeof value !== "object") return value;
  const source = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(source).sort()) sorted[key] = sortedValue(source[key]);
  return sorted;
}

/** Writes the JSON atomic. */
export async function writeJsonAtomic(path: string, value: unknown, options: AtomicJsonOptions = {}): Promise<void> {
  const valueToWrite = options.sortKeys ? sortedValue(value) : value;
  const text = JSON.stringify(valueToWrite, null, options.indent ?? 2) + "\n";
  await writeTextAtomic(path, text, options);
}
