// Pure User-IR slot helpers from live_slots.py: preview names, the page's slot DTOs and version keys.

import { inspectPayload } from "./floorInventory";
import { wavFromSamples } from "../ir";
import { VERSIONS, asciiName, isVersionKey, type CatalogEntry } from "../library";

export const PREVIEW_PREFIX = "~HXUB ";
export const PREVIEW_SLOT = 128;

export const VERSION_MODELS: Readonly<Record<string, string>> = {
  pedal: "HD2_AmpNAMPedal",
  light16: "HD2_AmpNAMLite16",
  light14: "HD2_AmpNAMLite14",
};

export class SlotError extends Error {
  /** Initializes the SlotError instance and its dependencies. */
  constructor(message: string) {
    super(message);
    this.name = "SlotError";
  }
}

export interface SlotCaptureRow {
  slot: number;
  id: string;
  name: string;
  gear: string;
  icon: string;
}

export interface SlotIrRow {
  slot: number;
  name: string;
}

export interface SlotStateFields {
  captures: SlotCaptureRow[];
  irs: SlotIrRow[];
  versionCaptures: SlotCaptureRow[];
  otherCaptures: unknown[];
  slot128: { name: string } | null;
}

export interface SlotStateInput {
  entries: Readonly<Record<string, CatalogEntry>>;
  names: ReadonlyMap<number, string>;
  iconFor: (identity: string) => string;
  versionSlots: (identity: string, key: string) => number[];
}

/** Returns the preview name. */
export function previewName(name: string): string {
  const plain = asciiName(String(name || "Preview")).replace(/~/g, "-");
  const text = (PREVIEW_PREFIX + plain).slice(0, 31).replace(/[ .]+$/, "");
  return text || PREVIEW_PREFIX.trim();
}

/** Implements the `contentIdOfSamples` helper in the live slots module. */
export function contentIdOfSamples(samples: readonly number[]): string {
  return inspectPayload(wavFromSamples(samples)).contentId;
}

/** Implements the `inSlotRange` helper in the live slots module. */
function inSlotRange(slot: number): boolean {
  return Number.isInteger(slot) && slot >= 1 && slot <= 127;
}

/** Implements the `uniqueSlots` helper in the live slots module. */
function uniqueSlots(slots: readonly unknown[]): number[] {
  return [...new Set(slots.filter((slot): slot is number => typeof slot === "number" && inSlotRange(slot)))];
}

/** Returns the capture name. */
function captureName(entry: CatalogEntry): string {
  return typeof entry.name === "string" ? entry.name : "";
}

/** Implements the `entryGear` helper in the live slots module. */
function entryGear(entry: CatalogEntry): string {
  return typeof entry.gear === "string" ? entry.gear : "";
}

/** Implements the `slotStateFields` helper in the live slots module. */
export function slotStateFields(input: SlotStateInput): SlotStateFields {
  const captures: SlotCaptureRow[] = [];
  const versions: SlotCaptureRow[] = [];
  const used = new Set<number>();
  for (const [identity, entry] of Object.entries(input.entries)) {
    const icon = input.iconFor(identity);
    const name = captureName(entry);
    const gear = entryGear(entry);
    for (const slot of uniqueSlots(Array.isArray(entry.irSlots) ? entry.irSlots : [])) {
      captures.push({ slot, id: identity, name, gear, icon });
      used.add(slot);
    }
    versions.push(...versionRows(input, identity, entry, icon, used));
  }
  const irs = [...input.names.entries()]
    .filter(([slot]) => slot >= 1 && slot < PREVIEW_SLOT && !used.has(slot))
    .sort(([left], [right]) => left - right)
    .map(([slot, name]) => ({ slot, name }));
  const slot128 = input.names.has(PREVIEW_SLOT) ? { name: input.names.get(PREVIEW_SLOT) ?? "" } : null;
  return { captures, irs, versionCaptures: versions, otherCaptures: [], slot128 };
}

/** Implements the `versionRows` helper in the live slots module. */
function versionRows(
  input: SlotStateInput,
  identity: string,
  entry: CatalogEntry,
  icon: string,
  used: Set<number>,
): SlotCaptureRow[] {
  const name = captureName(entry);
  const gear = entryGear(entry);
  const keys = Object.keys(entry.versions ?? {}).filter(isVersionKey);
  const rows: SlotCaptureRow[] = [];
  for (const key of keys) {
    for (const slot of uniqueSlots(input.versionSlots(identity, key))) {
      rows.push({
        slot,
        id: `${identity}:${key}`,
        name: `${name} (${VERSIONS[key].label})`,
        gear,
        icon,
      });
      used.add(slot);
    }
  }
  return rows;
}
