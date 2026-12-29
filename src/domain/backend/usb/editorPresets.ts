// Decoding of the librarian's preset-list and setlist-name replies.

import { decodeName } from "./names";
import { isUsbMap, type UsbMap, type UsbValue } from "./types";

/** Implements the `presetNamesFromReply` helper in the editor presets module. */
export function presetNamesFromReply(entries: readonly UsbValue[]): string[] {
  const numbered = new Map<number, string>();
  collectPresetNames(entries, numbered);
  return Array.from(numbered.keys())
    .sort((a, b) => a - b)
    .map((number) => numbered.get(number) ?? "");
}

/** Implements the `setlistNamesFromReply` helper in the editor presets module. */
export function setlistNamesFromReply(entries: readonly UsbValue[]): string[] {
  const names: string[] = [];
  for (const entry of entries) {
    if (isUsbMap(entry)) {
      const first = entry.values().next();
      names.push(decodeName(first.done ? "" : first.value));
      continue;
    }
    if (entry instanceof Uint8Array) {
      names.push(decodeName(entry));
      continue;
    }
    if (typeof entry === "string") names.push(decodeName(entry));
  }
  return names;
}

/** Collects the preset names. */
function collectPresetNames(entries: readonly UsbValue[], numbered: Map<number, string>): void {
  for (const entry of entries) {
    if (isUsbMap(entry)) addPresetEntry(entry, numbered);
  }
}

/** Adds the preset entry. */
function addPresetEntry(entry: UsbMap, numbered: Map<number, string>): void {
  for (const [number, name] of entry) {
    if (typeof number === "number" && Number.isInteger(number)) numbered.set(number, decodeName(name));
  }
}
