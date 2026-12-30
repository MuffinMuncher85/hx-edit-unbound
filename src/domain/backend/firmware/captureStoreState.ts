// The current view of the Floor capture store. A short or unreadable list is an error, never an empty store.

import type { StoreEntry, StoreList } from "../../../shared/types/floorCapture";
import type { CaptureKind } from "../../../shared/types/floorFirmware";

export type StoreListingResult = { status: "complete"; list: StoreList } | { status: "unreadable"; reason: string };

export interface StoreView {
  connectionId: string;
  status: "unread" | "current" | "unreadable";
  entries: readonly StoreEntry[];
  reason?: string;
  unknownWrites: readonly number[];
}

/** Checks that a value is a capture kind shared by the capture DTOs. */
function isKind(value: unknown): value is CaptureKind {
  return value === "original" || value === "light16" || value === "light14" || value === "pedal" || value === "full";
}

/** Validates a complete list without relaxing the numeric and identity rules. */
export function parseStoreListing(connectionId: string, raw: unknown): StoreListingResult {
  if (!Array.isArray(raw)) return { status: "unreadable", reason: "The Floor's capture list could not be read." };
  const entries: StoreEntry[] = [];
  const numbers = new Set<number>();
  for (const item of raw) {
    const entry = storeEntry(item, numbers);
    if (!entry) return unreadable();
    numbers.add(entry.number);
    entries.push(entry);
  }
  return { status: "complete", list: { connectionId, entries } };
}

/** Validates one raw row and returns a clean entry, or null for any partial record. */
function storeEntry(item: unknown, numbers: ReadonlySet<number>): StoreEntry | null {
  if (!item || typeof item !== "object") return null;
  const row = item as Record<string, unknown>;
  if (!validEntryFields(row, numbers)) return null;
  return {
    number: row.number as number,
    kind: row.kind as CaptureKind,
    name: row.name as string,
    identity: row.identity as string,
    ...(row.damaged === undefined ? {} : { damaged: row.damaged as boolean }),
    ...(row.picture === undefined ? {} : { picture: row.picture as string }),
    ...(row.localAssetId === undefined ? {} : { localAssetId: row.localAssetId as string }),
  };
}

/** Checks every field before allowing a row into the current store list. */
function validEntryFields(row: Record<string, unknown>, numbers: ReadonlySet<number>): boolean {
  const number = row.number;
  if (typeof number !== "number" || !Number.isInteger(number) || number < 1 || number > 128 || numbers.has(number))
    return false;
  if (!isKind(row.kind) || typeof row.name !== "string" || typeof row.identity !== "string" || !row.identity)
    return false;
  if (row.damaged !== undefined && typeof row.damaged !== "boolean") return false;
  if (row.picture !== undefined && typeof row.picture !== "string") return false;
  return row.localAssetId === undefined || typeof row.localAssetId === "string";
}

/** Returns the common unreadable-list result with no entries leaked into state. */
function unreadable(): StoreListingResult {
  return { status: "unreadable", reason: "The Floor's capture list could not be read." };
}

/** Starts a new store view for a connection without inheriting prior connection contents. */
export function newStoreView(connectionId: string): StoreView {
  return { connectionId, status: "unread", entries: [], unknownWrites: [] };
}

/** Applies a fresh complete or unreadable result, clearing stale entries on failure. */
export function applyStoreReading(view: StoreView, result: StoreListingResult): StoreView {
  if (result.status === "complete" && result.list.connectionId !== view.connectionId) {
    return { ...view, status: "unreadable", entries: [], reason: "The list belongs to a different Floor connection." };
  }
  if (result.status === "unreadable") return { ...view, status: "unreadable", entries: [], reason: result.reason };
  return { ...view, status: "current", entries: result.list.entries, reason: undefined };
}

/** Records a write as unknown so no consumer mistakes the previous list for confirmation of this write. */
export function markStoreWriteUnknown(view: StoreView, number: number): StoreView {
  return view.unknownWrites.includes(number) ? view : { ...view, unknownWrites: [...view.unknownWrites, number] };
}

/** Used when a current readback resolves the target number. */
export function resolveStoreWrite(view: StoreView, number: number): StoreView {
  return { ...view, unknownWrites: view.unknownWrites.filter((item) => item !== number) };
}
