// File and folder probes shared by the demo catalog's loaders and art pickers.

import fs from "node:fs/promises";

export async function readJson(file: string): Promise<unknown> {
  return JSON.parse(await fs.readFile(file, "utf8")) as unknown;
}

export async function readJsonOptional(file: string): Promise<unknown> {
  try {
    return await readJson(file);
  } catch {
    return null;
  }
}

export async function listFiles(folder: string | undefined): Promise<string[]> {
  if (!folder) return [];
  try {
    const entries = await fs.readdir(folder, { withFileTypes: true });
    return entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
  } catch {
    return [];
  }
}

export async function isDirectory(folder: string): Promise<boolean> {
  try {
    return (await fs.stat(folder)).isDirectory();
  } catch {
    return false;
  }
}

export async function firstDirectory(candidates: readonly unknown[]): Promise<string | null> {
  for (const candidate of candidates) {
    if (typeof candidate !== "string" || !candidate) continue;
    if (await isDirectory(candidate)) return candidate;
  }
  return null;
}
