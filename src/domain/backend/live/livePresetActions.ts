// Stored-preset load/list/save and the blob-based undo/redo history (floor_live._live_preset etc.).

import type { ServerMessage } from "../../../shared/protocol/messages";
import { isRecord } from "../catalog/catalogRecord";
import { clone } from "../session/bytes";
import { flushControlWrites, forgetControlSync } from "./liveControlSync";
import type { LiveHost, LiveLooking } from "./liveTypes";

/** Returns the error text. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Implements the `whole` helper in the live preset actions module. */
function whole(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

/** Implements the `presetDestination` helper in the live preset actions module. */
function presetDestination(host: LiveHost, value: unknown): { setlist: number; number: number } | string {
  const setlist = host.currentPreset.setlist;
  let nextSetlist: unknown = setlist;
  let nextNumber: unknown = host.currentPreset.preset;
  if (typeof value === "string" && (value === "previous" || value === "next")) {
    const count = host.editor.presetNames(setlist).length;
    if (count < 1) return "The unit did not send this setlist’s presets.";
    const delta = value === "next" ? 1 : -1;
    nextNumber = (((Number(nextNumber) + delta) % count) + count) % count;
  } else if (isRecord(value)) {
    nextSetlist = value.setlist ?? setlist;
    nextNumber = value.number;
  } else if (whole(value)) {
    nextNumber = value;
  } else {
    return "Invalid preset request.";
  }
  if (
    !whole(nextSetlist) ||
    !whole(nextNumber) ||
    nextSetlist < 0 ||
    nextSetlist >= 8 ||
    nextNumber < 0 ||
    nextNumber >= 128
  ) {
    return "That preset is not on the unit.";
  }
  return { setlist: nextSetlist, number: nextNumber };
}

/** Implements the `presetAction` helper in the live preset actions module. */
export function presetAction(host: LiveHost, value: unknown): ServerMessage[] {
  const destination = presetDestination(host, value);
  if (typeof destination === "string") return host.notice(destination);
  if (destination.setlist === host.currentPreset.setlist && destination.number === host.currentPreset.preset) {
    return host.messages();
  }
  host.undoBlobs.length = 0;
  host.redoBlobs.length = 0;
  host.currentPreset = host.editor.loadPreset(destination.number, destination.setlist, 0.8);
  host.metronomeDirty = false;
  host.looking = null;
  host.adopt(host.editor.editBuffer());
  return host.messages();
}

/** Implements the `setlistAction` helper in the live preset actions module. */
export function setlistAction(host: LiveHost, value: unknown): ServerMessage[] {
  const index = isRecord(value) ? value.setlist : undefined;
  if (!whole(index) || index < 0 || index >= 8) return host.notice("Invalid setlist.");
  const names = cachedSetlistNames(host);
  if (names.length === 0) return host.notice("The unit did not send its setlist names.");
  if (index >= names.length) return host.notice("That setlist is not on this unit.");
  const loaded = host.currentPreset.setlist;
  host.looking = index === loaded ? null : lookupSetlist(host, index);
  host.state.setlists ??= { names: [...names], shown: loaded };
  host.state.setlists.shown = index;
  host.state.looking = host.looking ? clone(host.looking) : null;
  return host.messages();
}

/** Implements the `cachedSetlistNames` helper in the live preset actions module. */
function cachedSetlistNames(host: LiveHost): string[] {
  if (host.setlistNames !== null) return host.setlistNames;
  try {
    host.setlistNames = host.editor.setlistNames();
  } catch {
    host.setlistNames = [];
  }
  return host.setlistNames;
}

/** Looks up the setlist. */
function lookupSetlist(host: LiveHost, index: number): LiveLooking {
  try {
    return { setlist: index, state: "ok", names: [...host.editor.presetNames(index)] };
  } catch {
    return { setlist: index, state: "failed", names: [] };
  }
}

/** Saves the action. */
export function saveAction(host: LiveHost, value: unknown): ServerMessage[] {
  if (!isRecord(value) || value.confirm !== true) {
    return host.notice("Saving to the unit needs the page’s confirmation.");
  }
  const preset = host.state.preset;
  const setlist = host.currentPreset.setlist ?? preset.setlist ?? 0;
  const number = host.currentPreset.preset ?? preset.number ?? 0;
  const name = host.currentPreset.name || preset.name || "";
  try {
    flushControlWrites(host);
    host.editor.savePreset(setlist, number, name);
  } catch (error) {
    return host.notice(`The unit did not save the preset: ${errorText(error)}`);
  }
  host.currentPreset.modified = false;
  host.metronomeDirty = false;
  return host.messages();
}

/** Implements the `historyStep` helper in the live preset actions module. */
export function historyStep(host: LiveHost, undo: boolean): ServerMessage[] {
  const source = undo ? host.undoBlobs : host.redoBlobs;
  const target = undo ? host.redoBlobs : host.undoBlobs;
  if (source.length === 0) return host.notice(undo ? "There is nothing to undo." : "There is nothing to redo.");
  forgetControlSync(host);
  target.push(host.blob);
  const blob = source.pop();
  if (blob === undefined) return host.messages();
  host.editor.setEditBuffer(blob, 0.4);
  host.adopt(blob);
  return host.messages();
}
