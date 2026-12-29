// The accepted slot-inventory view (nam_library.set_slot_inventory). Reading USB slots and
// computing payload content ids stay in the host/worker.

import { isRecord } from "../catalog/catalogRecord";
import { isCaptureIdentity } from "./rules";
import type { SlotInventory, SlotState } from "./types";

const SLOT_STATES: ReadonlySet<string> = new Set(["verified", "refreshing", "unverified", "partial"]);

/** Checks whether the value is a pending slot. */
export function isPendingSlot(slot: unknown): slot is number {
  return typeof slot === "number" && Number.isInteger(slot) && slot >= 1 && slot <= 127;
}

/** Validate the native observer's accepted, atomic slot view; null when malformed. */
export function validateSlotInventory(value: unknown): SlotInventory | null {
  if (!isRecord(value)) return null;
  const generation = value["epoch"];
  if (typeof generation !== "number" || !Number.isInteger(generation) || generation < 0) return null;
  const state = value["state"];
  if (typeof state !== "string" || !SLOT_STATES.has(state)) return null;
  const rows = value["entries"];
  if (!Array.isArray(rows)) return null;
  const entries: Array<[number, string]> = [];
  const seen = new Set<number>();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 2) return null;
    const [slot, content] = row as [unknown, unknown];
    if (!isPendingSlot(slot) || !isCaptureIdentity(content) || seen.has(slot)) return null;
    seen.add(slot);
    entries.push([slot, content]);
  }
  const remembered = value["remembered"] ?? [];
  if (!Array.isArray(remembered) || remembered.some((slot) => typeof slot !== "number" || !Number.isInteger(slot))) {
    return null;
  }
  return {
    generation,
    state: state as SlotState,
    entries,
    remembered: new Set(remembered as number[]),
  };
}
