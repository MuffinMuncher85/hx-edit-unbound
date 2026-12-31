// Shared constants and helpers for the Workbench's file commands.

import fsp from "node:fs/promises";
import type { Dirent } from "node:fs";
import path from "node:path";

import type { DropKind } from "../../shared/ipc/contracts";
import type { ServerMessage } from "../../shared/protocol/messages";

export const MAX_IMPORT_BYTES = 64 * 1024 * 1024;
export const MAX_HELIX_BYTES = 16 * 1024 * 1024;
export const MAX_NAM_FOLDER_FILES = 2000;
export const MAX_DROP_FILES = 200;
export const PICTURE_SIZE = 256;

export interface DroppedFileKind {
  route: string;
  extension: string;
  label: string;
}

export const DROPPED_FILES: Record<DropKind, DroppedFileKind> = {
  captures: { route: "/api/library/capture", extension: ".nam", label: ".nam captures" },
  irs: { route: "/api/library/ir", extension: ".wav", label: ".wav IRs" },
};

/** Implements the `notice` helper in the library files module. */
export function notice(text: string): ServerMessage[] {
  return [{ type: "notice", text }];
}

/** Implements the `messagesFrom` helper in the library files module. */
export function messagesFrom(value: unknown): ServerMessage[] {
  return Array.isArray(value)
    ? (value as ServerMessage[])
    : notice("Unexpected reply from the local Workbench server.");
}

/** Returns the attachment name. */
export function attachmentName(header: string | null | undefined): string | null {
  const match = /filename="?([^";]+)"?/i.exec(header || "");
  return match ? (match[1] ?? null) : null;
}

/** Collects the NAM files. */
export async function collectNamFiles(
  folder: string,
  found: string[] = [],
  limit: number = MAX_NAM_FOLDER_FILES,
): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await fsp.readdir(folder, { withFileTypes: true });
  } catch {
    return found;
  }
  const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of sorted) {
    if (found.length >= limit) break;
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) await collectNamFiles(full, found, limit);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith(".nam")) found.push(full);
  }
  return found;
}
