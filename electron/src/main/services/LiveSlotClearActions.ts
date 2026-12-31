// Clearing User IR slots, blocked while the loaded preset still uses a requested slot.

import type { ServerMessage } from "../../shared/protocol/messages";
import { isRecord } from "../../domain/backend/catalog/catalogRecord";
import { PREVIEW_SLOT } from "../../domain/backend/live/liveSlots";
import type { LiveSlotService } from "./LiveSlotService";
import { blockSlots, errorText, wholeSlot } from "./LiveSlotActionSupport";

/** Clears the action. */
export function clearAction(slots: LiveSlotService, value: unknown): ServerMessage[] {
  const list = isRecord(value) && Array.isArray(value.slots) ? value.slots : [];
  return clearSlots(slots, list);
}

/** Clears the slots. */
export function clearSlots(slots: LiveSlotService, requested: unknown[]): ServerMessage[] {
  const used = blockSlots(slots.host.state);
  const blocked = requested.find((slot) => typeof slot === "number" && used.has(slot));
  if (blocked !== undefined) {
    return slots.notice(`Slot ${String(blocked)} is used by the loaded preset and cannot be cleared.`);
  }
  if (!slots.synced) slots.sync();
  slots.busy = true;
  try {
    for (const slot of requested) clearOneSlot(slots, slot);
  } catch (error) {
    return slots.failure(errorText(error));
  } finally {
    slots.busy = false;
  }
  slots.sync();
  slots.applyState();
  return [...slots.host.messages(), ...slots.libraryMessages()];
}

/** Clears the one slot. */
function clearOneSlot(slots: LiveSlotService, slot: unknown): void {
  if (!wholeSlot(slot) || !slots.device.occupied(slot)) return;
  if (slot === PREVIEW_SLOT && slots.preview) return;
  slots.device.clearSlot(slot);
}
