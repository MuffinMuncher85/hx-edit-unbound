// The Library page's slot and capture actions: load/use/pick/end/replace, versions, clearing and the library
// actions the page sends through the 'levels' and 'library' asks.

import type { ServerMessage } from "../../shared/protocol/messages";
import { isRecord } from "../../domain/backend/catalog/catalogRecord";
import { PREVIEW_PREFIX, PREVIEW_SLOT, VERSION_MODELS, previewName } from "../../domain/backend/live/liveSlots";
import { isVersionKey } from "../../domain/backend/library";
import { sessionMessage } from "../../domain/backend/session/messages";
import type { SessionBlock } from "../../domain/backend/session/types";
import type { LiveSlotService } from "./LiveSlotService";

const LEVELS_UNAVAILABLE: Readonly<Record<string, string>> = {
  levelScan: "Levels is not available in this live session yet.",
  levelApply: "Levels is not available in this live session yet.",
  levelUndo: "Levels is not available in this live session yet.",
  levelGuitar: "Levels is not available in this live session yet.",
  levelGuitarRemove: "Levels is not available in this live session yet.",
  levelCancel: "Levels is not available in this live session yet.",
};

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function wholeSlot(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 128;
}

function numberSlots(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((slot): slot is number => wholeSlot(slot) && slot < PREVIEW_SLOT))].sort(
    (left, right) => left - right,
  );
}

function blockSlots(state: { blocks: SessionBlock[] }): Set<number> {
  const used = new Set<number>();
  for (const block of state.blocks) {
    if (wholeSlot(block.slot)) used.add(block.slot);
  }
  return used;
}

function captureIdentity(slots: LiveSlotService, value: unknown): string | null {
  if (typeof value !== "string" || !slots.entry(value)) return null;
  return value;
}

function versionSymbol(key: string): string {
  return key === "original" ? "HD2_AmpNAMLite" : (VERSION_MODELS[key] ?? "HD2_AmpNAMLite");
}

function versionChoice(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value === "original" || isVersionKey(value) ? value : null;
}

export async function levelsAction(slots: LiveSlotService, value: unknown): Promise<ServerMessage[]> {
  if (!isRecord(value)) return slots.notice("Invalid library action.");
  const doing = typeof value.do === "string" ? value.do : "";
  const arg = value.arg;
  const key = value.key;
  switch (doing) {
    case "open":
      return openPage(slots, value);
    case "close":
      return closePage(slots);
    case "end":
      return endAction(slots);
    case "load":
      return loadAction(slots, arg);
    case "use":
      return useAction(slots, arg);
    case "pick":
      return pickAction(slots, arg);
    case "replace":
      return replaceAction(slots, arg);
    case "versionDefault":
      return versionDefaultAction(slots, arg, key);
    case "versionRemove":
      return versionRemoveAction(slots, arg, key);
    case "useVersion":
      return useVersionAction(slots, arg, key);
    case "floorRemove":
      return floorRemoveAction(slots, arg, key);
    case "optimize":
    case "optimizeCancel":
    case "light":
    case "lightCancel":
    case "listen":
    case "listenStop":
    case "toolsDownload":
    case "toolsCancel":
    case "toolsRemove":
    case "toolsDismiss":
      return optimizeAction(slots, value);
    default:
      return unavailableLevels(slots, doing);
  }
}

async function optimizeAction(slots: LiveSlotService, value: unknown): Promise<ServerMessage[]> {
  const messages = await slots.optimize.handle(value);
  return [...messages, ...slots.sessionStatus()];
}

function unavailableLevels(slots: LiveSlotService, doing: string): ServerMessage[] {
  const text = LEVELS_UNAVAILABLE[doing];
  if (text) return slots.notice(text);
  return slots.notice("That library action is not available.");
}

export function libraryAction(slots: LiveSlotService, value: unknown): ServerMessage[] | Promise<ServerMessage[]> {
  if (isRecord(value) && (value.do === "versionDefault" || value.do === "versionRemove")) {
    return levelsAction(slots, value);
  }
  return slots.library.handleLocal("library", value);
}

function openPage(slots: LiveSlotService, value: Record<string, unknown>): ServerMessage[] {
  slots.page = typeof value.page === "string" ? value.page : "";
  if (slots.page !== "library") return slots.sessionStatus();
  if (!slots.synced) {
    slots.sync();
    slots.applyState();
  }
  return [...slots.stateMessage(), ...slots.sessionStatus(), ...slots.libraryMessages()];
}

function closePage(slots: LiveSlotService): ServerMessage[] {
  slots.page = "";
  const messages = slots.endPreview();
  return [...messages, ...slots.stateMessage(), sessionMessage("closed", {})];
}

function endAction(slots: LiveSlotService): ServerMessage[] {
  return [...slots.endPreview(), ...slots.stateMessage(), ...slots.sessionStatus()];
}

function loadAction(slots: LiveSlotService, arg: unknown): ServerMessage[] | Promise<ServerMessage[]> {
  const block = slots.selectedBlock();
  if (!block) return slots.notice("Select a NAM block in the chain first.");
  const identity = captureIdentity(slots, arg);
  if (!identity) return slots.notice("That capture is not in the NAM library.");
  return loadIntoSlot(slots, identity, undefined, block);
}

async function loadIntoSlot(
  slots: LiveSlotService,
  identity: string,
  wanted: number | undefined,
  block: SessionBlock,
): Promise<ServerMessage[]> {
  let target = wanted ?? slots.freeSlots()[0];
  if (target === undefined) {
    slots.pending = { kind: "load", identity };
    return slots.sessionStatus();
  }
  const place = target;
  slots.busy = true;
  let result: ServerMessage[];
  try {
    const payload = await slots.payloads.payloadFor(identity);
    result = await slots.installPut(place, payload, () => slots.putCapture(block, place, "HD2_AmpNAMLite"));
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

function useAction(slots: LiveSlotService, arg: unknown): ServerMessage[] {
  const block = slots.selectedBlock();
  if (!block) return slots.notice("Select a NAM block in the chain first.");
  const identity = captureIdentity(slots, arg);
  if (!identity) return slots.notice("That capture is not in the NAM library.");
  const slotsOnFloor = numberSlots(slots.entry(identity)?.irSlots);
  if (!slotsOnFloor.length) return slots.notice("That capture is not on the Floor yet; put it there first.");
  const result = slots.putCapture(block, slotsOnFloor[0]!, "HD2_AmpNAMLite");
  slots.applyState();
  return [...result, ...slots.stateMessage(), ...slots.sessionStatus()];
}

function pickAction(slots: LiveSlotService, arg: unknown): ServerMessage[] | Promise<ServerMessage[]> {
  const block = slots.selectedBlock();
  if (!block || !slots.canAudition()) return slots.notice("Select a NAM block in the chain first.");
  const identity = captureIdentity(slots, arg);
  if (!identity) return slots.notice("That capture is not in the NAM library.");
  const held = slots.device.nameOf(PREVIEW_SLOT);
  if (held !== undefined && !held.startsWith(PREVIEW_PREFIX)) {
    slots.pending = { kind: "preview", identity };
    return slots.sessionStatus();
  }
  return doPick(slots, block, identity, false);
}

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
    const name = previewName(slots.captureName(identity));
    const payload = await slots.payloads.payloadFor(identity);
    const preview = { name, samples: payload.samples, contentId: payload.contentId };
    result = await slots.installPut(PREVIEW_SLOT, preview, () => slots.putCapture(block, PREVIEW_SLOT));
    installed = result[0]?.type !== "notice";
    if (installed) slots.preview = { dsp: block.dsp, id: String(block.id), slot: original, name };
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

function replaceAction(slots: LiveSlotService, arg: unknown): ServerMessage[] | Promise<ServerMessage[]> {
  if (!wholeSlot(arg)) return slots.notice("Unknown slot.");
  const pending = slots.pending;
  slots.pending = null;
  if (!pending) return slots.sessionStatus();
  if (pending.kind === "preview") return replacePreview(slots, pending.identity);
  if (pending.kind === "load") return replaceLoad(slots, pending.identity, arg);
  return useVersionAction(slots, pending.identity, pending.key, arg);
}

function replacePreview(slots: LiveSlotService, identity: string): ServerMessage[] | Promise<ServerMessage[]> {
  const block = slots.selectedBlock();
  if (!block || !slots.canAudition()) return slots.notice("Select a NAM block in the chain first.");
  return doPick(slots, block, identity, true);
}

function replaceLoad(
  slots: LiveSlotService,
  identity: string,
  slot: number,
): ServerMessage[] | Promise<ServerMessage[]> {
  const block = slots.selectedBlock();
  if (!block) return slots.notice("Select a NAM block in the chain first.");
  return loadIntoSlot(slots, identity, slot, block);
}

function versionDefaultAction(slots: LiveSlotService, identityValue: unknown, keyValue: unknown): ServerMessage[] {
  const identity = captureIdentity(slots, identityValue);
  if (!identity) return slots.notice("That capture is not in the NAM library.");
  const key = keyValue === undefined || keyValue === null || keyValue === "" ? "original" : versionChoice(keyValue);
  if (!key) return slots.notice("Unknown capture version.");
  try {
    slots.library.repository.setDefault(identity, key);
  } catch (error) {
    return slots.notice(errorText(error));
  }
  slots.applyState();
  return [...slots.libraryMessages(), ...slots.sessionStatus()];
}

function versionRemoveAction(slots: LiveSlotService, identityValue: unknown, keyValue: unknown): ServerMessage[] {
  const identity = captureIdentity(slots, identityValue);
  if (!identity) return slots.notice("That capture is not in the NAM library.");
  const key = versionChoice(keyValue);
  if (!key || key === "original") return slots.notice("Unknown capture version.");
  try {
    slots.library.repository.removeVersion(identity, key);
  } catch (error) {
    return slots.notice(errorText(error));
  }
  slots.applyState();
  return [...slots.libraryMessages(), ...slots.stateMessage(), ...slots.sessionStatus()];
}

async function useVersionAction(
  slots: LiveSlotService,
  identityValue: unknown,
  keyValue: unknown,
  target?: number,
): Promise<ServerMessage[]> {
  const block = slots.selectedBlock();
  if (!block) return slots.notice("Select a NAM block in the chain first.");
  const identity = captureIdentity(slots, identityValue);
  if (!identity) return slots.notice("That capture is not in the NAM library.");
  const key = versionChoice(keyValue);
  if (!key) return slots.notice("Unknown capture version.");
  const entry = slots.entry(identity) ?? {};
  const places =
    key === "original" ? numberSlots(entry.irSlots) : slots.payloads.versionSlots(identity, key, slots.device.content);
  const place = places.length ? places[0] : (target ?? slots.freeSlots()[0]);
  if (place === undefined) {
    slots.pending = { kind: "version", identity, key };
    return slots.sessionStatus();
  }
  let result: ServerMessage[] = [];
  slots.busy = true;
  try {
    if (places.length) {
      result = slots.putCapture(block, place, versionSymbol(key));
    } else {
      const payload = await slots.payloads.payloadFor(identity, key === "original" ? undefined : key);
      result = await slots.installPut(place, payload, () => slots.putCapture(block, place, versionSymbol(key)));
    }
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

function floorRemoveAction(slots: LiveSlotService, identityValue: unknown, keyValue: unknown): ServerMessage[] {
  const identity = captureIdentity(slots, identityValue);
  if (!identity) return slots.notice("That capture is not in the NAM library.");
  const key = versionChoice(keyValue);
  if (!key) return slots.notice("Unknown capture version.");
  const entry = slots.entry(identity) ?? {};
  const places =
    key === "original" ? numberSlots(entry.irSlots) : slots.payloads.versionSlots(identity, key, slots.device.content);
  if (!places.length) return slots.notice("That version is not on the Floor.");
  const used = blockSlots(slots.host.state);
  if (places.some((slot) => used.has(slot))) return slots.notice("The loaded preset still uses that version.");
  return clearSlots(slots, places);
}

export function clearAction(slots: LiveSlotService, value: unknown): ServerMessage[] {
  const list = isRecord(value) && Array.isArray(value.slots) ? value.slots : [];
  return clearSlots(slots, list);
}

function clearSlots(slots: LiveSlotService, requested: unknown[]): ServerMessage[] {
  const used = blockSlots(slots.host.state);
  const blocked = requested.find((slot) => typeof slot === "number" && used.has(slot));
  if (blocked !== undefined) {
    return slots.notice(`Slot ${String(blocked)} is used by the loaded preset and cannot be cleared.`);
  }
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

function clearOneSlot(slots: LiveSlotService, slot: unknown): void {
  if (!wholeSlot(slot) || !slots.device.occupied(slot)) return;
  if (slot === PREVIEW_SLOT && slots.preview) return;
  slots.device.clearSlot(slot);
}
