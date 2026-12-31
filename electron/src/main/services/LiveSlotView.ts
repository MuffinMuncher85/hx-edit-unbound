// Status and state-message views for the live slot service.

import type { ServerMessage } from "../../shared/protocol/messages";
import { putCaptureAction } from "../../domain/backend/live/liveBlockActions";
import { PREVIEW_SLOT, slotStateFields, type SlotStateFields } from "../../domain/backend/live/liveSlots";
import type { LibraryRow } from "../../domain/backend/library";
import type { StoreEntry } from "../../shared/types/floorCapture";
import { clone } from "../../domain/backend/session/bytes";
import { sessionMessage, stateMessage } from "../../domain/backend/session/messages";
import { capabilitiesForEditor } from "./floor/FirmwareBlockService";
import type { LiveSlotService } from "./LiveSlotService";
import { errorText } from "./LiveSlotActionSupport";
import { CapturePreviewService } from "./floor/CapturePreviewService";

/** Builds one drawer row from a confirmed store entry and its local library row when it is known here. */
function storeCaptureRow(
  slots: LiveSlotService,
  rows: readonly LibraryRow[],
  entry: StoreEntry,
): Record<string, unknown> {
  const local = rows.find((row) => row.aliases.includes(entry.name) || row.name === entry.name);
  return {
    slot: entry.number,
    ...(local ? { id: local.id } : {}),
    name: local?.name || entry.name || "Store number " + entry.number,
    gear: local?.gear || "",
    icon: local?.icon || (entry.name ? slots.library.autoIcon(entry.name) : ""),
    variant: entry.version ?? entry.kind,
    storage: "store",
    storeIdentity: entry.identity,
    ...(entry.ampId ? { storeAmpId: entry.ampId } : {}),
    ...(entry.damaged ? { damaged: true } : {}),
  };
}

/** Reads the capture store's own capture list on a Lite-store Floor; null means use the legacy IR-slot list. */
function liveStoreCaptureRows(
  slots: LiveSlotService,
  rows: readonly LibraryRow[],
): Array<Record<string, unknown>> | null {
  const state = capabilitiesForEditor(slots.host.editor, slots.host.syncEpoch ?? "live");
  if (state.status !== "current" || state.capabilities.captureStore.mode !== "all-kinds") return null;
  const adapter = slots.storeAdapter();
  if (!adapter) return null;
  let listed;
  try {
    listed = adapter.list(state.capabilities.connectionId, state.capabilities.captureStore.versionRegion === true);
  } catch {
    return null;
  }
  if (!listed.ok) return null;
  return listed.value.entries.map((entry) => storeCaptureRow(slots, rows, entry));
}

/** Implements the `liveSlotStateFields` helper in the live slot view module. */
export function liveSlotStateFields(slots: LiveSlotService): Record<string, unknown> {
  const entries = slots.library.repository.entries();
  const rows = slots.library.view().rows;
  const icons = new Map<string, string>();
  for (const row of rows) icons.set(row.id, row.icon ?? "");
  const fields: SlotStateFields = slotStateFields({
    entries,
    names: slots.device.names,
    /** Implements the `iconFor` helper in the live slot view module. */
    iconFor: (identity) => icons.get(identity) ?? "",
    /** Implements the `versionSlots` helper in the live slot view module. */
    versionSlots: (identity, key) => slots.payloads.versionSlots(identity, key, slots.device.content),
  });
  const storeCaptures = liveStoreCaptureRows(slots, rows);
  if (storeCaptures !== null) return { ...fields, irCaptures: fields.captures, captures: storeCaptures };
  return { ...fields };
}

/** Implements the `liveSlotStatus` helper in the live slot view module. */
export function liveSlotStatus(slots: LiveSlotService): Record<string, unknown> {
  const block = slots.selectedBlock();
  return {
    navigation: true,
    can_install: slots.canPut(),
    can_audition: slots.canAudition(),
    busy: slots.busy || slots.levels.isBusy(),
    trial: slots.preview ? { name: slots.preview.name } : null,
    replace: liveSlotReplaceList(slots),
    ...slots.optimize.statusFields(),
    level: slots.levels.view(),
    levelPage: slots.page === "level",
    text: slots.error || slots.device.error || "",
    block_model: block && typeof block.model === "string" ? block.model : "",
    block_slot: block && typeof block.slot === "number" ? block.slot : null,
  };
}

/** Implements the `liveSlotReplaceList` helper in the live slot view module. */
function liveSlotReplaceList(slots: LiveSlotService): unknown[] {
  if (!slots.pending) return [];
  if (slots.pending.kind === "preview" && slots.device.occupied(PREVIEW_SLOT)) {
    return [[PREVIEW_SLOT, slots.device.nameOf(PREVIEW_SLOT) ?? ""]];
  }
  if (slots.freeSlots().length > 0) return [];
  return slots.device
    .slots()
    .filter(([slot]) => slot < PREVIEW_SLOT)
    .map(([slot, name]) => [slot, name, []]);
}

/** Implements the `liveSlotEndPreview` helper in the live slot view module. */
function removeStorePreview(slots: LiveSlotService, number: number): ServerMessage[] {
  const removed = new CapturePreviewService(slots.storeAdapter()).end(number);
  return removed.ok ? [] : slots.notice(removed.reason);
}

/** Clears the IR preview slot only when this preview still owns its expected name. */
function clearIrPreview(slots: LiveSlotService, name: string): ServerMessage[] {
  try {
    if (slots.device.nameOf(PREVIEW_SLOT) === name) slots.device.clearSlot(PREVIEW_SLOT);
    return [];
  } catch (error) {
    return slots.notice(`Could not clear preview slot 128: ${errorText(error)}`);
  }
}

/** Implements the `liveSlotEndPreview` helper in the live slot view module. */
export function liveSlotEndPreview(slots: LiveSlotService, keepBlock = false): ServerMessage[] {
  const preview = slots.preview;
  slots.preview = null;
  if (!preview) return [];
  const messages: ServerMessage[] = [];
  const block = slots.host.state.blocks.find((item) => item.dsp === preview.dsp && item.id === preview.id) ?? null;
  if (!keepBlock && block && typeof preview.slot === "number") {
    try {
      messages.push(...putCaptureAction(slots.host, block, preview.slot, preview.model));
    } catch (error) {
      messages.push(...slots.notice(`Could not put the block back: ${errorText(error)}`));
    }
  }
  messages.push(
    ...(preview.store ? removeStorePreview(slots, preview.store.number) : clearIrPreview(slots, preview.name)),
  );
  slots.sync();
  slots.applyState();
  return messages;
}

/** Implements the `liveSlotFailure` helper in the live slot view module. */
export function liveSlotFailure(slots: LiveSlotService, error: unknown): ServerMessage[] {
  const text = errorText(error);
  slots.sync();
  slots.applyState();
  slots.error = text;
  return slots.notice(text);
}

/** Returns the live slot state message. */
export function liveSlotStateMessage(slots: LiveSlotService): ServerMessage[] {
  return [stateMessage(clone(slots.host.state))];
}

/** Implements the `liveSlotSessionStatus` helper in the live slot view module. */
export function liveSlotSessionStatus(slots: LiveSlotService): ServerMessage[] {
  return [sessionMessage("status", slots.status())];
}

/** Returns the live slot library messages. */
export function liveSlotLibraryMessages(slots: LiveSlotService): ServerMessage[] {
  return slots.library.messages();
}

/** Implements the `liveSlotIsHardwareBusy` helper in the live slot view module. */
export function liveSlotIsHardwareBusy(slots: LiveSlotService): boolean {
  return slots.busy || slots.levels.isBusy() || slots.optimize.isBusy();
}
