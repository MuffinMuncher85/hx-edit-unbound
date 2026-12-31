// In-memory demo library actions: edits, capture slots, dropped slots and the library page's Floor asks.

import type { ServerMessage } from "../../../shared/protocol/messages";
import { isRecord } from "../catalog/catalogRecord";
import { isWholeNumber } from "./bytes";
import { captureAction } from "./blockActions";
import { sessionMessage } from "./messages";
import { checkedLibrary } from "./settings";
import type { CaptureRow, DemoContext } from "./types";

/** Implements the `entrySlots` helper in the library actions module. */
function entrySlots(ctx: DemoContext, identity: string): number[] {
  const entry = ctx.libraryEntries[identity];
  const slots = entry?.irSlots;
  return Array.isArray(slots) ? slots.filter(isWholeNumber) : [];
}

/** Synchronizes the capture slot. */
export function syncCaptureSlot(ctx: DemoContext, identity: string, slot: number): void {
  const entry = ctx.libraryEntries[identity];
  if (!entry) return;
  const slots = [...new Set([...entrySlots(ctx, identity), slot])].sort((a, b) => a - b);
  entry.irSlots = slots;
  const capture: CaptureRow = {
    slot,
    id: identity,
    name: typeof entry.name === "string" ? entry.name : "",
    gear: typeof entry.gear === "string" ? entry.gear : "",
    icon: "",
  };
  ctx.state.captures = ctx.state.captures.filter((item) => item.slot !== slot);
  const view = ctx.libraryView();
  const row = view.rows.find((item) => item.id === identity);
  capture.icon = row?.icon ?? "";
  ctx.state.captures.push(capture);
}

/** Implements the `freeSlot` helper in the library actions module. */
function freeSlot(ctx: DemoContext): number | null {
  const used = new Set([...ctx.state.captures, ...ctx.state.irs].map((item) => item.slot));
  for (let slot = 1; slot < 128; slot += 1) {
    if (!used.has(slot)) return slot;
  }
  return null;
}

/** Implements the `editLibraryAction` helper in the library actions module. */
export function editLibraryAction(ctx: DemoContext, value: unknown): ServerMessage[] {
  if (
    isRecord(value) &&
    value.do === "iconDelete" &&
    typeof value.value === "string" &&
    value.value in ctx.demoPictures
  ) {
    deleteIcon(ctx, value.value);
    return ctx.libraryMessage();
  }
  if (isRecord(value) && value.do === "removeMany" && Array.isArray(value.ids)) return removeManyDemo(ctx, value.ids);
  const checked = checkedLibrary(value, ctx.libraryEntries);
  if (!checked) return ctx.notice("That library change does not apply to the local demo sample.");
  const [action, identity, choice] = checked;
  if (action === "remove" && identity) {
    delete ctx.libraryEntries[identity];
    delete ctx.namBytes[identity];
  } else if (action === "gear" && identity) {
    ctx.libraryEntries[identity]!.gear = String(choice);
  } else if (action === "instrument" && identity) {
    if (choice) ctx.libraryEntries[identity]!.instrument = String(choice);
    else delete ctx.libraryEntries[identity]!.instrument;
  } else if (action === "icon" && identity) {
    if (choice) ctx.libraryEntries[identity]!.icon = String(choice);
    else delete ctx.libraryEntries[identity]!.icon;
  } else if (action === "iconDelete" && typeof choice === "string") {
    deleteIcon(ctx, choice);
  } else {
    return ctx.notice("That library action is for the demo’s local content only.");
  }
  return ctx.libraryMessage();
}

/** Removes each selected demo capture and reports each outcome separately. */
function removeManyDemo(ctx: DemoContext, ids: unknown[]): ServerMessage[] {
  if (!ids.length || !ids.every((id) => typeof id === "string") || new Set(ids).size !== ids.length) {
    return ctx.notice("That capture selection is not available.");
  }
  const messages: ServerMessage[] = [];
  for (const id of ids as string[]) {
    const entry = ctx.libraryEntries[id];
    if (!entry) {
      messages.push(...ctx.notice(`“${id}” is no longer in the demo library.`));
      continue;
    }
    delete ctx.libraryEntries[id];
    delete ctx.namBytes[id];
    messages.push(...ctx.notice(`Removed “${String(entry.name || "Capture")}” from the demo library.`));
  }
  return [...messages, ...ctx.libraryMessage()];
}

/** Deletes the icon. */
function deleteIcon(ctx: DemoContext, choice: string): void {
  delete ctx.demoPictures[choice];
  for (const entry of Object.values(ctx.libraryEntries)) {
    if (entry.icon === choice) delete entry.icon;
  }
}

/** Clears the slots action. */
export function clearSlotsAction(ctx: DemoContext, value: unknown): ServerMessage[] {
  const slots = isRecord(value) ? value.slots : undefined;
  if (!Array.isArray(slots) || slots.length === 0 || !slots.every(isWholeNumber)) {
    return ctx.notice("Invalid demo slots.");
  }
  const used = new Set(ctx.state.blocks.map((block) => block.slot).filter(isWholeNumber));
  if (slots.some((slot) => used.has(slot))) {
    return ctx.notice("A block in the demo preset still uses this slot.");
  }
  const removed = new Set(slots);
  ctx.state.captures = ctx.state.captures.filter((item) => !removed.has(item.slot));
  ctx.state.irs = ctx.state.irs.filter((item) => !removed.has(item.slot));
  for (const entry of Object.values(ctx.libraryEntries)) {
    const own = entrySlotsOf(entry);
    entry.irSlots = own.filter((slot) => !removed.has(slot));
  }
  return [...ctx.messages(), ...ctx.libraryMessage()];
}

/** Implements the `entrySlotsOf` helper in the library actions module. */
function entrySlotsOf(entry: DemoContext["libraryEntries"][string]): number[] {
  const slots = entry["irSlots"];
  return Array.isArray(slots) ? slots.filter(isWholeNumber) : [];
}

/** Applies the library capture. */
function applyLibraryCapture(ctx: DemoContext, identity: string): ServerMessage[] {
  const entry = ctx.libraryEntries[identity];
  if (!entry) return ctx.notice("The capture is not in the demo library.");
  const selected = ctx.state.selected;
  const block = isRecord(selected) ? ctx.findBlock(selected, true) : null;
  if (!block) return ctx.notice("Select a block in the chain to assign a capture to it.");
  let slot = entrySlots(ctx, identity)[0];
  if (slot === undefined) {
    const found = freeSlot(ctx);
    if (found === null) return ctx.notice("All 127 demo capture slots are full.");
    slot = found;
    syncCaptureSlot(ctx, identity, slot);
  }
  return captureAction(ctx, { dsp: block.dsp, id: block.id, slot });
}

/** Opens the status. */
function openStatus(): ServerMessage[] {
  return [
    sessionMessage("status", {
      navigation: true,
      can_install: true,
      can_audition: true,
      busy: false,
      trial: null,
      replace: [],
      can_train: false,
      can_optimize: false,
      levelPage: false,
      text: "Demo session: changes stay in memory; no Floor or audio connection.",
    }),
  ];
}

/** Implements the `floorRemove` helper in the library actions module. */
function floorRemove(ctx: DemoContext, identity: string): ServerMessage[] {
  const entry = ctx.libraryEntries[identity];
  if (!entry) return ctx.notice("That action needs the Floor or the audio engine.");
  const slots = entrySlots(ctx, identity);
  const used = new Set(ctx.state.blocks.map((block) => block.slot).filter(isWholeNumber));
  if (slots.some((slot) => used.has(slot))) return ctx.notice("A block in the demo preset still uses this slot.");
  ctx.state.captures = ctx.state.captures.filter((item) => !slots.includes(item.slot));
  entry.irSlots = [];
  entry.rememberedSlots = [];
  return [...ctx.messages(), ...ctx.libraryMessage()];
}

/** Implements the `libraryFloorAction` helper in the library actions module. */
export function libraryFloorAction(ctx: DemoContext, value: unknown): ServerMessage[] {
  if (!isRecord(value)) return ctx.notice("Invalid library action.");
  const doing = value.do;
  const identity = value.arg;
  if (doing === "open" && value.page === "library") return openStatus();
  if (doing === "close") return [sessionMessage("closed", {})];
  if ((doing === "load" || doing === "use") && typeof identity === "string") {
    const result = applyLibraryCapture(ctx, identity);
    return result[0]?.type === "state" ? [...result, ...ctx.libraryMessage()] : result;
  }
  if (doing === "pick" && typeof identity === "string" && identity in ctx.libraryEntries) {
    ctx.tonePreview = identity;
    return ctx.notice("Visual preview selected. The demo plays no sound.");
  }
  if (doing === "end") {
    ctx.tonePreview = null;
    return ctx.notice("Demo preview ended.");
  }
  if (doing === "floorRemove" && typeof identity === "string" && identity in ctx.libraryEntries) {
    return floorRemove(ctx, identity);
  }
  if (typeof doing === "string" && doing.startsWith("level")) {
    return ctx.notice("Levels needs a connected Floor. The offline demo has no audio or Floor.");
  }
  if (doing === "listen" || doing === "listenStop") {
    return ctx.notice("Hear needs a live Floor session; the offline demo has no PC audio playback or training jobs.");
  }
  return ctx.notice("That action needs the Floor or the audio engine.");
}

/** Implements the `demoToneAction` helper in the library actions module. */
export function demoToneAction(ctx: DemoContext, value: unknown): ServerMessage[] {
  const identity = isRecord(value) && typeof value.id === "string" ? value.id : null;
  let slot: unknown = isRecord(value) ? value.slot : undefined;
  if (identity && identity in ctx.libraryEntries) slot = entrySlots(ctx, identity).at(0) ?? null;
  if (slot === null || slot === undefined) return ctx.notice("Choose a demo tone.");
  if (isRecord(value) && value.preview === true) {
    ctx.tonePreview = identity || String(slot);
    return ctx.notice("Tone selected for show only; no sound is played in the offline demo.");
  }
  if (!isRecord(ctx.state.selected)) return ctx.notice("Select a chain block before assigning this tone.");
  return captureAction(ctx, { ...ctx.state.selected, slot });
}
