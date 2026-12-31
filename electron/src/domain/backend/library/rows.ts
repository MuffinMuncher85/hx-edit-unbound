// The library row the Workbench and library window draw, from nam_library.library_row.

import { isRecord, type UnknownRecord } from "../catalog/catalogRecord";
import { GEARS, VERSIONS, isInstrumentName, isVersionKey } from "./constants";
import { instrumentOf } from "./rules";
import type { CatalogEntry, IconResolver, LibraryRow, VersionRow } from "./types";

/** Returns the entry text. */
function entryText(entry: UnknownRecord, key: string): string {
  const value = entry[key];
  return typeof value === "string" ? value : value === undefined || value === null ? "" : String(value);
}

/** Implements the `entryArray` helper in the rows module. */
function entryArray<T>(entry: UnknownRecord, key: string, fallback: T[]): T[] {
  const value = entry[key];
  return Array.isArray(value) ? (value as T[]) : fallback;
}

/** Implements the `entryRecord` helper in the rows module. */
function entryRecord(entry: UnknownRecord, key: string): UnknownRecord {
  const value = entry[key];
  return isRecord(value) ? value : {};
}

/** Implements the `versionRows` helper in the rows module. */
function versionRows(entry: UnknownRecord): VersionRow[] {
  const versions = entryRecord(entry, "versions");
  const rows: VersionRow[] = [];
  for (const key of Object.keys(versions).sort()) {
    if (!isVersionKey(key)) continue;
    const value = versions[key];
    if (!isRecord(value)) continue;
    rows.push({
      key,
      label: VERSIONS[key].label,
      block: VERSIONS[key].block,
      quality: typeof value["quality"] === "string" ? value["quality"] : "unknown",
      error: value["error"],
    });
  }
  return rows;
}

/** Implements the `defaultVersionFor` helper in the rows module. */
function defaultVersionFor(entry: UnknownRecord): string {
  const chosen = entry["defaultVersion"];
  return typeof chosen === "string" && Object.prototype.hasOwnProperty.call(entryRecord(entry, "versions"), chosen)
    ? chosen
    : "original";
}

const DEFAULT_ICONS: IconResolver = {
  /** Implements the `iconFor` helper in the rows module. */
  iconFor: (entry) => (typeof entry["icon"] === "string" ? entry["icon"] : ""),
  /** Implements the `iconAuto` helper in the rows module. */
  iconAuto: () => "",
  /** Implements the `iconChosen` helper in the rows module. */
  iconChosen: (entry, icon) => icon === entry["icon"],
};

/** nam_library.library_row: one capture as the pages show it. */
export function libraryRow(identity: string, value: CatalogEntry, icons: IconResolver = DEFAULT_ICONS): LibraryRow {
  const name = entryText(value, "name");
  const gear = entryText(value, "gear");
  const icon = icons.iconFor(value);
  const gearLabel = Object.prototype.hasOwnProperty.call(GEARS, gear) ? GEARS[gear as keyof typeof GEARS] : "Unsorted";
  return {
    id: identity,
    name,
    gear,
    gearLabel,
    aliases: [entryText(value, "irName")],
    added: entryText(value, "added"),
    source: entryText(value, "source"),
    irSlots: entryArray<number>(value, "irSlots", []),
    versionSlots: entryRecord(value, "versionSlots") as Record<string, number[]>,
    slotState: entryText(value, "slotState") || "unverified",
    rememberedSlots: entryArray<number>(value, "rememberedSlots", []),
    canTrain: typeof value["canTrain"] === "boolean" ? value["canTrain"] : true,
    pendingSlots: entryArray<number>(value, "pendingSlots", []),
    icon,
    iconChosen: icons.iconChosen(value, icon),
    iconAuto: icons.iconAuto(name, gear || null),
    instrument: instrumentOf(value),
    instrumentChosen: isInstrumentName(value["instrument"]),
    versions: versionRows(value),
    defaultVersion: defaultVersionFor(value),
  };
}

/** The rows for every catalog entry, preserving catalog insertion order. */
export function libraryRows(entries: Readonly<UnknownRecord>, icons?: IconResolver): LibraryRow[] {
  const rows: LibraryRow[] = [];
  for (const [identity, value] of Object.entries(entries)) {
    if (isRecord(value)) rows.push(libraryRow(identity, value as CatalogEntry, icons));
  }
  return rows;
}
