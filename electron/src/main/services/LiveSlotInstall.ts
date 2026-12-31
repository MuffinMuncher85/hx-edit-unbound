// Slot writes with rollback: a failed put restores the previous slot payload.

import type { ServerMessage } from "../../shared/protocol/messages";
import type { LiveSlotService } from "./LiveSlotService";
import type { SlotPayload, SlotSnapshot } from "./LiveSlotDevice";

/** Installs the put. */
export function installPut(
  slots: LiveSlotService,
  slot: number,
  payload: SlotPayload,
  put: () => ServerMessage[],
): ServerMessage[] {
  const previous = slots.device.slotSnapshot(slot);
  try {
    if (previous) slots.device.clearSlot(slot);
    slots.device.writeSlot(slot, payload);
    const result = put();
    if (result[0]?.type === "notice") restoreSlot(slots, slot, previous);
    return result;
  } catch (error) {
    restoreSlot(slots, slot, previous);
    throw error;
  }
}

/** Installs the slot. */
export function installSlot(slots: LiveSlotService, slot: number, payload: SlotPayload): void {
  const previous = slots.device.slotSnapshot(slot);
  try {
    if (previous) slots.device.clearSlot(slot);
    slots.device.writeSlot(slot, payload);
  } catch (error) {
    restoreSlot(slots, slot, previous);
    throw error;
  }
}

/** Restores the slot. */
function restoreSlot(slots: LiveSlotService, slot: number, previous: SlotSnapshot | null): void {
  slots.device.restoreSlot(slot, previous);
  slots.device.syncQuietly();
}
