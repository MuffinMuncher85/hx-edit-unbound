// The Library page's capture actions: load, use, audition (pick) and replace a pending placement.

import type { ServerMessage } from "../../shared/protocol/messages";
import { PREVIEW_PREFIX, PREVIEW_SLOT, previewName } from "../../domain/backend/live/liveSlots";
import { wavFromSamples } from "../../domain/backend/ir";
import type { SessionBlock } from "../../domain/backend/session/types";
import type { LiveSlotService } from "./LiveSlotService";
import { captureIdentity, errorText, numberSlots, wholeSlot } from "./LiveSlotActionSupport";
import { useVersionAction } from "./LiveSlotVersionActions";
import { CapturePreviewService } from "./floor/CapturePreviewService";

/** Loads the action. */
export function loadAction(slots: LiveSlotService, arg: unknown): ServerMessage[] | Promise<ServerMessage[]> {
  const block = slots.selectedBlock();
  if (!block) return slots.notice("Select a NAM block in the chain first.");
  const identity = captureIdentity(slots, arg);
  if (!identity) return slots.notice("That capture is not in the NAM library.");
  return loadIntoSlot(slots, identity, undefined, block);
}

/** Installs each selected capture in its own free User IR slot and reports every outcome separately. */
export async function loadManyAction(slots: LiveSlotService, arg: unknown): Promise<ServerMessage[]> {
  if (!Array.isArray(arg) || !arg.length || !arg.every((id) => typeof id === "string")) {
    return slots.notice("Choose one or more captures for the Floor.");
  }
  const ids = [...new Set(arg as string[])];
  const outcomes: ServerMessage[] = [];
  for (const id of ids) outcomes.push(...(await placeOneCapture(slots, id)));
  slots.sync();
  slots.applyState();
  return [...outcomes, ...slots.stateMessage(), ...slots.libraryMessages(), ...slots.sessionStatus()];
}

/** Places one selected capture in the next free slot or explains its own refusal. */
async function placeOneCapture(slots: LiveSlotService, id: string): Promise<ServerMessage[]> {
  const entry = slots.entry(id);
  if (!entry) return slots.notice(`“${id}” is no longer in the NAM library.`);
  const name = String(entry.name || "Capture");
  const existing = numberSlots(entry.irSlots);
  if (existing.length) return slots.notice(`“${name}” is already in User IR slot ${existing[0]}.`);
  const place = slots.freeSlots()[0];
  if (place === undefined) return slots.notice(`No free User IR slot remains for “${name}”.`);
  try {
    const payload = await slots.payloads.payloadFor(id);
    slots.installPut(place, payload, () => slots.sessionStatus());
    return slots.notice(`Placed “${name}” in User IR slot ${place}.`);
  } catch (error) {
    return slots.notice(`Could not place “${name}”: ${errorText(error)}`);
  }
}

/** Loads the into slot. */
async function loadIntoSlot(
  slots: LiveSlotService,
  identity: string,
  wanted: number | undefined,
  block: SessionBlock,
): Promise<ServerMessage[]> {
  const application = slots.captureBlock("original");
  if (!application.ok) return slots.notice(application.reason);
  const target = wanted ?? slots.freeSlots()[0];
  if (target === undefined) {
    slots.pending = { kind: "load", identity };
    return slots.sessionStatus();
  }
  const place = target;
  slots.busy = true;
  let result: ServerMessage[];
  try {
    const payload = await slots.payloads.payloadFor(identity);
    result = await slots.installPut(place, payload, () => slots.putCapture(block, place, application.symbol));
  } catch (error) {
    return slots.failure(errorText(error));
  } finally {
    slots.busy = false;
  }
  slots.pending = null;
  slots.sync();
  slots.applyState();
  return [...result, ...slots.stateMessage(), ...slots.libraryMessages(), ...slots.sessionStatus()];
}

/** Provides the React hook state and behavior for action. */
export function useAction(slots: LiveSlotService, arg: unknown): ServerMessage[] {
  const block = slots.selectedBlock();
  if (!block) return slots.notice("Select a NAM block in the chain first.");
  const identity = captureIdentity(slots, arg);
  if (!identity) return slots.notice("That capture is not in the NAM library.");
  const slotsOnFloor = numberSlots(slots.entry(identity)?.irSlots);
  if (!slotsOnFloor.length) return slots.notice("That capture is not on the Floor yet; put it there first.");
  const application = slots.captureBlock("original");
  if (!application.ok) return slots.notice(application.reason);
  const result = slots.putCapture(block, slotsOnFloor[0]!, application.symbol);
  slots.applyState();
  return [...result, ...slots.stateMessage(), ...slots.sessionStatus()];
}

/** Picks the action. */
export function pickAction(slots: LiveSlotService, arg: unknown): ServerMessage[] | Promise<ServerMessage[]> {
  const block = slots.selectedBlock();
  if (!block || !slots.canAudition()) return slots.notice("Select a NAM block in the chain first.");
  const identity = captureIdentity(slots, arg);
  if (!identity) return slots.notice("That capture is not in the NAM library.");
  const application = slots.captureBlock("original");
  if (application.ok && application.placement === "store") return storePick(slots, block, identity, application.symbol);
  const held = slots.device.nameOf(PREVIEW_SLOT);
  if (held !== undefined && !held.startsWith(PREVIEW_PREFIX)) {
    slots.pending = { kind: "preview", identity };
    return slots.sessionStatus();
  }
  return doPick(slots, block, identity, false);
}

/** Uses a temporary capture-store number for the preview instead of touching User IR slot 128. */
async function storePick(
  slots: LiveSlotService,
  block: SessionBlock,
  identity: string,
  symbol: string,
): Promise<ServerMessage[]> {
  const adapter = slots.storeAdapter();
  if (!adapter) return slots.notice("The Floor's librarian channel is unavailable.");
  if (slots.preview) slots.endPreview();
  return installStorePreview(slots, block, identity, symbol, adapter);
}

/** Uploads one temporary store entry, puts the block on its number and remembers it for end-preview cleanup. */
function rememberStorePreview(
  slots: LiveSlotService,
  block: SessionBlock,
  identity: string,
  original: number | null,
  model: string,
  name: string,
  number: number,
): void {
  slots.preview = { dsp: block.dsp, id: String(block.id), slot: original, name, identity, model, store: { number } };
  slots.sync();
  slots.applyState();
}

/** Uploads one temporary store entry, puts the block on its number and remembers it for end-preview cleanup. */
async function installStorePreview(
  slots: LiveSlotService,
  block: SessionBlock,
  identity: string,
  symbol: string,
  adapter: NonNullable<ReturnType<LiveSlotService["storeAdapter"]>>,
): Promise<ServerMessage[]> {
  let number: number | null = null;
  try {
    const payload = await slots.payloads.payloadFor(identity);
    const preview = new CapturePreviewService(adapter);
    const started = preview.start(slots.host.syncEpoch ?? "live", {
      name: payload.name,
      kind: "original",
      data: wavFromSamples(payload.samples),
    });
    if (!started.ok) return slots.notice(started.reason);
    number = started.number;
    const original = typeof block.slot === "number" ? block.slot : null;
    const model = String(block.model);
    const result = slots.putCapture(block, number, symbol);
    if (result[0]?.type === "notice") {
      const removed = preview.end(number);
      return removed.ok ? result : [...result, ...slots.notice(removed.reason)];
    }
    rememberStorePreview(slots, block, identity, original, model, payload.name, number);
    return [...result, ...slots.stateMessage(), ...slots.sessionStatus()];
  } catch (error) {
    if (number !== null) adapter.delete(number);
    return slots.failure(errorText(error));
  }
}

/** Implements the `doPick` helper in the live slot capture actions module. */
async function doPick(
  slots: LiveSlotService,
  block: SessionBlock,
  identity: string,
  replacing: boolean,
): Promise<ServerMessage[]> {
  slots.busy = true;
  let result: ServerMessage[] = [];
  let installed = false;
  try {
    if (slots.preview) slots.endPreview();
    if (!replacing && slots.device.occupied(PREVIEW_SLOT)) slots.device.clearSlot(PREVIEW_SLOT);
    const original = typeof block.slot === "number" ? block.slot : null;
    const model = String(block.model);
    const name = previewName(slots.captureName(identity));
    const payload = await slots.payloads.payloadFor(identity);
    const preview = { name, samples: payload.samples, contentId: payload.contentId };
    result = await slots.installPut(PREVIEW_SLOT, preview, () => slots.putCapture(block, PREVIEW_SLOT));
    installed = result[0]?.type !== "notice";
    if (installed) slots.preview = { dsp: block.dsp, id: String(block.id), slot: original, name, identity, model };
  } catch (error) {
    return slots.failure(errorText(error));
  } finally {
    slots.busy = false;
  }
  slots.pending = null;
  slots.sync();
  slots.applyState();
  if (!installed) return result;
  return [...result, ...slots.stateMessage(), ...slots.sessionStatus()];
}

/** Implements the `replaceAction` helper in the live slot capture actions module. */
export function replaceAction(slots: LiveSlotService, arg: unknown): ServerMessage[] | Promise<ServerMessage[]> {
  if (!wholeSlot(arg)) return slots.notice("Unknown slot.");
  const pending = slots.pending;
  slots.pending = null;
  if (!pending) return slots.sessionStatus();
  if (pending.kind === "preview") return replacePreview(slots, pending.identity);
  if (pending.kind === "load") return replaceLoad(slots, pending.identity, arg);
  return useVersionAction(slots, pending.identity, pending.key, arg);
}

/** Implements the `replacePreview` helper in the live slot capture actions module. */
function replacePreview(slots: LiveSlotService, identity: string): ServerMessage[] | Promise<ServerMessage[]> {
  const block = slots.selectedBlock();
  if (!block || !slots.canAudition()) return slots.notice("Select a NAM block in the chain first.");
  return doPick(slots, block, identity, true);
}

/** Implements the `replaceLoad` helper in the live slot capture actions module. */
function replaceLoad(
  slots: LiveSlotService,
  identity: string,
  slot: number,
): ServerMessage[] | Promise<ServerMessage[]> {
  const block = slots.selectedBlock();
  if (!block) return slots.notice("Select a NAM block in the chain first.");
  return loadIntoSlot(slots, identity, slot, block);
}
