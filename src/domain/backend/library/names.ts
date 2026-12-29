// User IR slot names and exported-file names from nam_library.py.

import { isRecord, type UnknownRecord } from "../catalog/catalogRecord";
import { IR_NAME_LIMIT, VERSIONS, VERSION_TAGS, isVersionKey, type VersionKey } from "./constants";
import { asciiName, keepEnd } from "./rules";

const UNSAFE_NAME = /[<>:"/\\|?*\u0000-\u001f]/g;

/** Compares the text. */
function compareText(left: string, right: string): number {
  const a = Array.from(left);
  const b = Array.from(right);
  const length = Math.min(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const leftCode = a[index]?.codePointAt(0) ?? 0;
    const rightCode = b[index]?.codePointAt(0) ?? 0;
    if (leftCode !== rightCode) return leftCode - rightCode;
  }
  return a.length - b.length;
}

/** Returns the entry text. */
function entryText(entry: UnknownRecord, key: string): string {
  const value = entry[key];
  return value === undefined || value === null ? "" : String(value);
}

/** Returns the sanitize name. */
function sanitizeName(name: string): string {
  return name.replace(UNSAFE_NAME, "");
}

/** Returns the available slot name. */
function availableSlotName(wanted: string, taken: ReadonlySet<string>): string {
  let name = keepEnd(wanted);
  let number = 2;
  while (taken.has(name.toLowerCase())) {
    const tag = ` ${number}`;
    name = keepEnd(wanted, IR_NAME_LIMIT - tag.length) + tag;
    number += 1;
  }
  return name;
}

/**
 * nam_library.slot_names: each kept capture's User IR name. Captures whose names were cut to the
 * same irName get a distinct name keeping their own ending, numbered case-insensitively (oldest first).
 */
export function slotNames(entries: Readonly<UnknownRecord>): Record<string, string> {
  const names: Record<string, string> = {};
  for (const [identity, value] of Object.entries(entries)) {
    if (!isRecord(value) || typeof value["irName"] !== "string") continue;
    names[identity] = value["irName"];
  }
  const groups = new Map<string, string[]>();
  for (const [identity, name] of Object.entries(names)) {
    const key = name.toLowerCase();
    const group = groups.get(key);
    if (group) group.push(identity);
    else groups.set(key, [identity]);
  }
  const taken = new Set<string>();
  for (const [key, group] of groups) if (group.length === 1) taken.add(key);
  const ordered = [...groups.entries()].sort(([left], [right]) => compareText(left, right));
  for (const [, group] of ordered) {
    if (group.length === 1) continue;
    const oldestFirst = [...group].sort((left, right) => {
      const leftEntry = isRecord(entries[left]) ? entries[left] : {};
      const rightEntry = isRecord(entries[right]) ? entries[right] : {};
      const added = compareText(
        entryText(leftEntry as UnknownRecord, "added"),
        entryText(rightEntry as UnknownRecord, "added"),
      );
      return added !== 0 ? added : compareText(left, right);
    });
    for (const identity of oldestFirst) {
      const entry = entries[identity];
      const record = isRecord(entry) ? entry : {};
      const own = entryText(record, "name") || names[identity] || "";
      const wanted = asciiName(sanitizeName(own));
      const name = availableSlotName(wanted, taken);
      taken.add(name.toLowerCase());
      names[identity] = name;
    }
  }
  return names;
}

/** nam_modes.mode_tag: the tag a converted profile's name carries for a mode. */
export function modeTag(mode: string | null | undefined): string {
  if (mode === null || mode === undefined || mode === "original") return "";
  return mode === "pedal" ? " PED" : ` L${mode.split("-")[0]}`;
}

/** nam_modes.light_name: a trained copy's file name. */
export function lightName(sourceStem: string, layers: number): string {
  const suffix = layers === 23 ? " A2" : layers ? ` L${layers}` : " PED";
  return keepEnd(sourceStem, IR_NAME_LIMIT - suffix.length) + suffix + (layers ? ".nam" : ".wav");
}

/** nam_library export_version: the file name handed to HX Edit for a kept version. */
export function versionExportName(entries: Readonly<UnknownRecord>, identity: string, key: VersionKey): string {
  if (!isVersionKey(key)) throw new Error(`Unknown version: ${String(key)}`);
  const entry = entries[identity];
  const record = isRecord(entry) ? entry : {};
  const names = slotNames(entries);
  const name = names[identity] || entryText(record, "name");
  const tag = VERSION_TAGS[key];
  return keepEnd(asciiName(sanitizeName(name)), IR_NAME_LIMIT - tag.length) + tag;
}

/** Whether a slot name can be used as a capture's export file name. */
export function isValidExportName(name: unknown): name is string {
  if (typeof name !== "string" || !name || name === "." || name === "..") return false;
  if (/[\u0000-\u001f<>:"/\\|?*]/.test(name)) return false;
  return name === name.replace(/[ .]+$/, "");
}

/** nam_library.version_path: where a kept version lives (it may not exist yet). */
export function versionFileName(identity: string, key: VersionKey): string {
  return `${identity}.${key}${VERSIONS[key].extension}`;
}
