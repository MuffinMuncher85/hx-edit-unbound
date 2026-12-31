// Catalog mutations on the parsed entries object, kept free of filesystem access.

import { isRecord, type UnknownRecord } from "../catalog/catalogRecord";
import {
  IR_NAME_LIMIT,
  VERSION_PAYLOAD_PATTERN,
  VERSIONS,
  isGearName,
  isInstrumentName,
  isVersionKey,
  type InstrumentName,
  type VersionKey,
} from "./constants";
import { fileStem, versionQuality } from "./rules";
import type { CatalogEntry, EntryDecoration, VersionRecord } from "./types";

/** Checks the `hasOwn` condition. */
function hasOwn(record: UnknownRecord, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

/** Implements the `recordAt` helper in the entries module. */
function recordAt(entries: UnknownRecord, identity: string): CatalogEntry | null {
  const value = entries[identity];
  return isRecord(value) ? value : null;
}

/** Implements the `requiredEntry` helper in the entries module. */
function requiredEntry(entries: UnknownRecord, identity: string): CatalogEntry {
  const entry = recordAt(entries, identity);
  if (!entry) throw new Error(identity);
  return entry;
}

/** Implements the `texts` helper in the entries module. */
function texts(value: unknown): string {
  return value === undefined || value === null ? "" : String(value);
}

/** Implements the `versionsOf` helper in the entries module. */
function versionsOf(entry: CatalogEntry): Record<string, unknown> {
  return isRecord(entry.versions) ? entry.versions : {};
}

export interface AddCaptureInput {
  identity: string;
  fileName: string;
  dataGear: string;
  name?: string | null;
  gear?: string | null;
  source?: string;
  date: string;
}

/** nam_library.add_data: keep one catalog entry per identity, defaults only on first import. */
export function addCaptureEntry(
  entries: UnknownRecord,
  input: AddCaptureInput,
): { entry: CatalogEntry; isNew: boolean } {
  const stem = fileStem(input.fileName);
  const irName = stem.slice(0, IR_NAME_LIMIT).replace(/[ .]+$/, "") || "NAM";
  const isNew = !hasOwn(entries, input.identity);
  const existing = recordAt(entries, input.identity);
  const entry: CatalogEntry = existing ?? { added: input.date };
  if (!existing) entries[input.identity] = entry;
  if (!hasOwn(entry, "name")) entry.name = input.name || stem;
  if (!hasOwn(entry, "irName")) entry.irName = irName;
  if (!hasOwn(entry, "gear")) {
    entry.gear = input.gear !== undefined && input.gear !== null ? input.gear : input.dataGear;
  }
  if (input.source && (input.source !== "file" || !hasOwn(entry, "source"))) {
    entry.source = input.source;
  }
  return { entry, isNew };
}

export interface CaptureUpdate {
  gear?: string | null;
  name?: string | null;
}

/** nam_library.update: a chosen gear (kept as override) and/or a trimmed display name. */
export function updateCaptureEntry(entries: UnknownRecord, identity: string, change: CaptureUpdate): CatalogEntry {
  const entry = requiredEntry(entries, identity);
  if (change.gear !== undefined && change.gear !== null) {
    if (!isGearName(change.gear)) throw new Error(`Unknown type: ${change.gear}`);
    if (!hasOwn(entry, "sourceGear")) entry.sourceGear = texts(entry.gear);
    entry.gear = change.gear;
    entry.gearOverride = change.gear;
  }
  if (change.name !== undefined && change.name !== null && change.name.trim()) {
    entry.name = change.name.trim().slice(0, 200);
  }
  return entry;
}

/** nam_library.reset_gear: go back to the gear read from the capture's own metadata. */
export function resetGearEntry(entries: UnknownRecord, identity: string): CatalogEntry {
  const entry = requiredEntry(entries, identity);
  if (hasOwn(entry, "sourceGear")) entry.gear = texts(entry.sourceGear);
  delete entry.gearOverride;
  return entry;
}

/** Sets the instrument entry. */
export function setInstrumentEntry(
  entries: UnknownRecord,
  identity: string,
  instrument: string | null | undefined,
): CatalogEntry {
  if (instrument && !isInstrumentName(instrument)) throw new Error(`Unknown instrument: ${instrument}`);
  const entry = requiredEntry(entries, identity);
  if (instrument) entry.instrument = instrument as InstrumentName;
  else delete entry.instrument;
  return entry;
}

/** Sets the icon entry. */
export function setIconEntry(entries: UnknownRecord, identity: string, icon: string | null | undefined): CatalogEntry {
  const entry = requiredEntry(entries, identity);
  if (icon) entry.icon = icon;
  else delete entry.icon;
  return entry;
}

/** nam_library.set_default: the version Load on Floor uses, or null for the original. */
export function setDefaultVersionEntry(
  entries: UnknownRecord,
  identity: string,
  key: string | null | undefined,
): CatalogEntry {
  const chosen = key === null || key === undefined || key === "" || key === "original" ? null : key;
  if (chosen !== null && !isVersionKey(chosen)) throw new Error(`Unknown version: ${chosen}`);
  const entry = requiredEntry(entries, identity);
  if (chosen !== null && !hasOwn(versionsOf(entry), chosen)) throw new Error("This capture has no such version.");
  if (chosen === null) delete entry.defaultVersion;
  else entry.defaultVersion = chosen;
  return entry;
}

/** nam_library.default_version: the kept version key, else 'original'. */
export function defaultVersionOf(entry: unknown): string {
  if (!isRecord(entry)) return "original";
  const key = entry["defaultVersion"];
  return isVersionKey(key) && hasOwn(versionsOf(entry), key) ? key : "original";
}

export interface VersionRecordInput {
  added: string;
  size: number;
  converter?: string;
  error?: unknown;
}

/** Creates the version record. */
export function makeVersionRecord(input: VersionRecordInput): VersionRecord {
  const record: VersionRecord = {
    added: input.added,
    size: input.size,
    converter: String(input.converter ?? "").slice(0, 80),
  };
  if (typeof input.error === "number" && Number.isFinite(input.error) && input.error >= 0) {
    record.error = Math.round(input.error * 1e6) / 1e6;
  }
  return record;
}

/** nam_library.add_version: keep a version record under the capture's catalog entry. */
export function addVersionEntry(
  entries: UnknownRecord,
  identity: string,
  key: string,
  record: VersionRecord,
  originalAvailable: boolean,
): VersionKey {
  if (!isVersionKey(key)) throw new Error(`Unknown version: ${key}`);
  const entry = requiredEntry(entries, identity);
  if (!originalAvailable) throw new Error("Only a capture with its original .nam can be optimized");
  const versions = versionsOf(entry);
  versions[key] = record;
  entry.versions = versions;
  return key;
}

/** nam_library.remove_version: drop the version record; false when this capture lacks it. */
export function removeVersionEntry(entries: UnknownRecord, identity: string, key: string): boolean {
  if (!isVersionKey(key)) throw new Error(`Unknown version: ${key}`);
  const entry = recordAt(entries, identity);
  if (!entry) return false;
  const versions = versionsOf(entry);
  if (!hasOwn(versions, key)) return false;
  delete versions[key];
  if (entry.defaultVersion === key) delete entry.defaultVersion;
  if (Object.keys(versions).length > 0) entry.versions = versions;
  else delete entry.versions;
  return true;
}

/** nam_library.register_version_payload: remember the payload a .nam version converts to. */
export function setVersionPayload(entries: UnknownRecord, identity: string, key: string, payload: string): boolean {
  if (!isVersionKey(key) || VERSIONS[key].extension !== ".nam") {
    throw new Error(`Not a converted version: ${key}`);
  }
  if (!VERSION_PAYLOAD_PATTERN.test(payload)) throw new Error("Converted version is not a NAM payload");
  const entry = recordAt(entries, identity);
  const versions = entry ? versionsOf(entry) : {};
  const version = versions[key];
  if (!isRecord(version)) throw new Error("This capture has no such version");
  if (version["payload"] === payload) return false;
  version["payload"] = payload;
  return true;
}

/** nam_library.attach_original: attach the .nam behind a kept WAV, keeping its identity. */
export function attachOriginalEntry(entries: UnknownRecord, identity: string, original: string): CatalogEntry {
  const entry = requiredEntry(entries, identity);
  if ((entry.format ?? ".nam") !== ".wav") throw new Error("Only a kept WAV takes an original .nam");
  const duplicate =
    hasOwn(entries, original) ||
    Object.values(entries).some((other) => isRecord(other) && other !== entry && other["original"] === original);
  if (duplicate) throw new Error("That .nam is already in the library");
  entry.original = original;
  return entry;
}

/** nam_library.entries: decorate an entry with versions, version quality and slot evidence. */
export function decorateEntry(identity: string, entry: CatalogEntry, decoration: EntryDecoration = {}): CatalogEntry {
  const versions: Record<string, Record<string, unknown>> = {};
  for (const [key, value] of Object.entries(versionsOf(entry))) {
    if (isVersionKey(key) && isRecord(value)) versions[key] = { ...value, quality: versionQuality(value["error"]) };
  }
  const slotEntries = decoration.slotInventory?.entries ?? [];
  const payloads = decoration.payloads ?? new Set<string>();
  const slotContent = new Map<string, number[]>();
  for (const [slot, content] of slotEntries) {
    const slots = slotContent.get(content);
    if (slots) slots.push(slot);
    else slotContent.set(content, [slot]);
  }
  const irSlots = [...payloads]
    .flatMap((payload) => slotContent.get(payload) ?? [])
    .sort((left, right) => left - right);
  const versionSlots: Record<string, number[]> = {};
  for (const [payload, found] of decoration.versionPayloads ?? []) {
    if (found.identity !== identity) continue;
    versionSlots[found.key] = [...new Set(slotContent.get(payload) ?? [])].sort((a, b) => a - b);
  }
  const remembered = decoration.slotInventory?.remembered ?? new Set<number>();
  const pendingSlots = [...(decoration.pendingSlots ?? new Map<number, string>())]
    .filter(([, capture]) => capture === identity)
    .map(([slot]) => slot)
    .sort((left, right) => left - right);
  return {
    ...entry,
    canTrain: (entry.format ?? ".nam") === ".nam" || Boolean(decoration.originalAvailable),
    versions,
    irSlots,
    versionSlots,
    slotState: decoration.slotInventory?.state ?? "unverified",
    rememberedSlots: irSlots.filter((slot) => remembered.has(slot)),
    pendingSlots,
  };
}
