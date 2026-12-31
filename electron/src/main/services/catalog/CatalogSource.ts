// Reads and validates one user-selected HX Edit 3.82 resource directory: fixed-name regular files only, safe
// source entries, existing 3.82 readers for the Core files, JSON shape checks for the optional metadata.

import fs from "node:fs/promises";
import path from "node:path";

import { loadMessagePack } from "../../../domain/backend/catalog/helixCatalog";
import { isRecord } from "../../../domain/backend/catalog/catalogRecord";
import { CORE_MEMBERS, SOURCE_MEMBERS, SYMBOL_MEMBER } from "../../../domain/backend/catalog/catalogManifest";

export interface CatalogSourceRead {
  directory?: string;
  members: Map<string, Buffer>;
  missingCore: string[];
  missingOptional: string[];
  error?: string;
}

/** Core files the source provides under their fixed names. */
const CORE_SET: ReadonlySet<string> = new Set(CORE_MEMBERS);
const OPTIONAL_SET: ReadonlySet<string> = new Set(SOURCE_MEMBERS.filter((name) => !CORE_SET.has(name)));

/** Decode the Core messagepack files and check the shapes the existing 3.82 readers expect. */
function coreContentError(definitions: unknown, tree: unknown, controls: unknown): string | null {
  if (!Array.isArray(definitions) && !isRecord(definitions)) {
    return "HelixModelDefs.bin is not a recognised HX Edit 3.82 model-definitions file.";
  }
  if (!isRecord(tree) || !Array.isArray(tree.categories)) {
    return "HX_ModelCatalog.bin is not a recognised HX Edit 3.82 model catalog.";
  }
  if (!isRecord(controls)) return "HelixControls.json is not a recognised HX Edit 3.82 controls file.";
  return null;
}

/** Validate one Core member's bytes by parsing it with the existing readers. */
function validateCoreMember(name: string, bytes: Buffer): string | null {
  try {
    if (name === "HelixModelDefs.bin") {
      const value = loadMessagePack(bytes, { cleanStrings: true });
      return Array.isArray(value) || isRecord(value) ? null : "HelixModelDefs.bin could not be decoded.";
    }
    if (name === "HX_ModelCatalog.bin") {
      const value = loadMessagePack(bytes, { cleanStrings: true });
      return isRecord(value) && Array.isArray(value.categories)
        ? null
        : "HX_ModelCatalog.bin is not a recognised HX Edit 3.82 model catalog.";
    }
    const value: unknown = JSON.parse(bytes.toString("utf8"));
    return isRecord(value) ? null : "HelixControls.json is not a recognised HX Edit 3.82 controls file.";
  } catch {
    return `${name} could not be read as an HX Edit 3.82 catalog file.`;
  }
}

/** Validate one optional member's bytes; invalid optional files are treated as missing, never as fatal. */
function optionalMemberValid(name: string, bytes: Buffer): boolean {
  try {
    const value: unknown = JSON.parse(bytes.toString("utf8"));
    if (name === SYMBOL_MEMBER) return Array.isArray(value);
    if (name === "HX_ModelCatalog.json") return isRecord(value);
    return Array.isArray(value);
  } catch {
    return false;
  }
}

/** Core content error across all three present Core members. */
export function coreContentErrorFor(members: ReadonlyMap<string, Buffer>): string | null {
  const values = CORE_MEMBERS.map((name) => members.get(name));
  if (values.some((value) => value === undefined)) return null;
  const [definitions, tree, controls] = values as Buffer[];
  try {
    return coreContentError(
      loadMessagePack(definitions!, { cleanStrings: true }),
      loadMessagePack(tree!, { cleanStrings: true }),
      JSON.parse(controls!.toString("utf8")) as unknown,
    );
  } catch {
    return "The selected folder does not hold a readable HX Edit 3.82 Core catalog.";
  }
}

/** Resolve the picked folder, accepting an HX Edit-style `res` child when the picked folder itself lacks it. */
async function resolveDirectory(sourceDirectory: string): Promise<string | null> {
  const first = path.resolve(sourceDirectory);
  try {
    if ((await fs.stat(first)).isDirectory()) return first;
  } catch {
    return null;
  }
  return null;
}

/** Whether a `res` child exists below a picked application folder. */
async function resourcesChild(directory: string): Promise<string | null> {
  const child = path.join(directory, "res");
  try {
    return (await fs.stat(child)).isDirectory() ? child : null;
  } catch {
    return null;
  }
}

/** Inspect one fixed-name source entry; returns an error message for unsafe or unreadable entries. */
async function readEntry(directory: string, name: string): Promise<{ bytes?: Buffer; error?: string }> {
  const file = path.join(directory, name);
  let info: Awaited<ReturnType<typeof fs.lstat>>;
  try {
    info = await fs.lstat(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    const message = `Catalog member ${name} could not be read from the selected folder.`;
    return { error: message };
  }
  if (info.isSymbolicLink()) {
    return {
      error: `Catalog member ${name} is a symbolic link; choose a folder whose catalog files are regular files.`,
    };
  }
  if (!info.isFile()) return {};
  try {
    return { bytes: await fs.readFile(file) };
  } catch {
    return { error: `Catalog member ${name} could not be read. Check the folder's permissions and choose it again.` };
  }
}

interface CollectedOne {
  bytes?: Buffer;
  error?: string;
  optionalMissing?: boolean;
}

/** Classify one fixed-name source entry: accepted bytes, an error, or an optional gap. */
async function collectOne(directory: string, name: string): Promise<CollectedOne> {
  const entry = await readEntry(directory, name);
  if (entry.error) return { error: entry.error };
  if (entry.bytes === undefined) return OPTIONAL_SET.has(name) ? { optionalMissing: true } : {};
  if (CORE_SET.has(name)) {
    const error = validateCoreMember(name, entry.bytes);
    return error ? { error } : { bytes: entry.bytes };
  }
  return optionalMemberValid(name, entry.bytes) ? { bytes: entry.bytes } : { optionalMissing: true };
}

/** Collect the accepted files, the missing Core names and the missing optional names from a directory. */
async function collect(
  directory: string,
): Promise<{ members: Map<string, Buffer>; missingOptional: string[]; error?: string }> {
  const members = new Map<string, Buffer>();
  const missingOptional: string[] = [];
  for (const name of SOURCE_MEMBERS) {
    const one = await collectOne(directory, name);
    if (one.error) return { members, missingOptional, error: one.error };
    if (one.optionalMissing) missingOptional.push(name);
    if (one.bytes) members.set(name, one.bytes);
  }
  return { members, missingOptional };
}

/** Read and validate one selected source directory for an import. */
async function readCatalogSource(sourceDirectory: string): Promise<CatalogSourceRead> {
  const directory = await resolveDirectory(sourceDirectory);
  if (!directory) {
    return {
      members: new Map(),
      missingCore: [...CORE_MEMBERS],
      missingOptional: [...OPTIONAL_SET],
      error: "The selected source folder does not exist or is not a directory.",
    };
  }
  const collected = await collect(directory);
  if (collected.error) {
    return {
      members: collected.members,
      missingCore: [...CORE_MEMBERS],
      missingOptional: collected.missingOptional,
      error: collected.error,
    };
  }
  const missingCore = CORE_MEMBERS.filter((name) => !collected.members.has(name));
  const contentError = coreContentErrorFor(collected.members);
  if (contentError) {
    return {
      directory,
      members: collected.members,
      missingCore,
      missingOptional: collected.missingOptional,
      error: contentError,
    };
  }
  return { directory, members: collected.members, missingCore, missingOptional: collected.missingOptional };
}

/** Read an HX Edit application folder by checking its `res` child; used when the picked folder itself has no Core. */
export async function readCatalogSourceWithRes(sourceDirectory: string): Promise<CatalogSourceRead> {
  const read = await readCatalogSource(sourceDirectory);
  if (read.directory && read.missingCore.length === CORE_MEMBERS.length && !read.error) {
    const child = await resourcesChild(read.directory);
    if (child) return readCatalogSource(child);
  }
  return read;
}

/** The optional member names that are absent from a candidate (used for Import Operation.missingOptional). */
export function missingOptionalFor(names: ReadonlySet<string>): string[] {
  return [...OPTIONAL_SET].filter((name) => !names.has(name));
}
