// The Library page's saved preferences, stored next to the NAM library folder.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { isRecord } from "../../domain/backend/catalog/catalogRecord";
import { clone } from "../../domain/backend/session/bytes";
import type { ServerMessage } from "../../shared/protocol/messages";
import type { LiveSlotService } from "./LiveSlotService";

export interface SlotPrefs {
  levels: Record<string, unknown>;
}

/** Returns the slot prefs path. */
export function slotPrefsPath(slots: Pick<LiveSlotService, "library">): string {
  return join(dirname(slots.library.repository.folder), "workbench-prefs.json");
}

/** Loads the slot prefs. */
export function loadSlotPrefs(path: string): SlotPrefs {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (isRecord(parsed) && isRecord(parsed.levels)) return { levels: { ...parsed.levels } };
  } catch {
    // No saved preferences yet, or the file is not ours to read.
  }
  return { levels: {} };
}

/** Updates the slot prefs. */
export function updateSlotPrefs(slots: LiveSlotService, value: unknown): ServerMessage[] {
  if (!isRecord(value) || !isRecord(value.levels)) return [];
  slots.prefs = { levels: clone(value.levels) as Record<string, unknown> };
  try {
    const target = slotPrefsPath(slots);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, JSON.stringify(slots.prefs), "utf8");
  } catch {
    // The preferences are a convenience; the Floor does not depend on them.
  }
  return [];
}
