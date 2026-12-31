// Snapshot-name edits in the blob and stored preset renames on the unit (floor_live._live_rename).

import type { ServerMessage } from "../../../shared/protocol/messages";
import { isRecord } from "../catalog/catalogRecord";
import { setSnapshotName } from "../helix/helixSnapshots";
import type { LiveHost, LivePresetRename } from "./liveTypes";

/** Returns the error text. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Implements the `printable` helper in the live name actions module. */
function printable(name: string): boolean {
  for (let index = 0; index < name.length; index++) {
    const code = name.charCodeAt(index);
    if (code < 0x20 || code >= 0x7f) return false;
  }
  return true;
}

/** Implements the `renameAction` helper in the live name actions module. */
export function renameAction(host: LiveHost, value: unknown): ServerMessage[] {
  if (!isRecord(value)) return host.notice("Invalid rename.");
  if (value.what === "preset") return renameStoredPreset(host, value);
  if (value.what !== "snapshot") return host.notice("Unknown rename request.");
  return renameSnapshot(host, value);
}

/** Implements the `renameSnapshot` helper in the live name actions module. */
function renameSnapshot(host: LiveHost, value: Record<string, unknown>): ServerMessage[] {
  const index = value.index;
  const name = value.name;
  const count = host.state.snapshots.length;
  if (
    typeof index !== "number" ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= count ||
    typeof name !== "string" ||
    name.length < 1 ||
    name.length > 10 ||
    !printable(name) ||
    name !== name.trimEnd()
  ) {
    return host.notice("Invalid snapshot name.");
  }
  if (host.state.snapshots[index] === name) return host.messages();
  const previous = host.blob;
  try {
    setSnapshotName(host.sections, index, name);
  } catch (error) {
    return host.notice(errorText(error));
  }
  host.state.snapshots[index] = name;
  host.commitBlob(previous);
  host.refresh();
  return host.messages();
}

/** Implements the `validPresetRename` helper in the live name actions module. */
function validPresetRename(value: Record<string, unknown>): boolean {
  const setlist = value.setlist;
  const number = value.number;
  const name = value.name;
  return (
    typeof setlist === "number" &&
    Number.isInteger(setlist) &&
    setlist >= 0 &&
    setlist < 8 &&
    typeof number === "number" &&
    Number.isInteger(number) &&
    number >= 0 &&
    number < 128 &&
    typeof name === "string" &&
    name.length >= 1 &&
    name.length <= 16 &&
    printable(name) &&
    name === name.trimEnd()
  );
}

/** Implements the `renameStoredPreset` helper in the live name actions module. */
function renameStoredPreset(host: LiveHost, value: Record<string, unknown>): ServerMessage[] {
  if (!validPresetRename(value)) return host.notice("Invalid preset name.");
  const setlist = value.setlist as number;
  const number = value.number as number;
  const name = value.name as string;
  const attempt: LivePresetRename = { setlist, number, name, state: "asked" };
  host.presetRename = attempt;
  try {
    host.editor.renamePreset(setlist, number, name);
  } catch (error) {
    failAttempt(host, attempt, errorText(error));
    return host.messages();
  }
  const names = confirmRename(host, attempt);
  if (attempt.state === "ok") applyConfirmedRename(host, attempt, names);
  host.state.presetRename = { ...attempt };
  return host.messages();
}

/** Implements the `failAttempt` helper in the live name actions module. */
function failAttempt(host: LiveHost, attempt: LivePresetRename, error: string): void {
  attempt.state = "failed";
  attempt.error = error;
  host.state.presetRename = { ...attempt };
}

/** Implements the `confirmRename` helper in the live name actions module. */
function confirmRename(host: LiveHost, attempt: LivePresetRename): string[] | null {
  const deadline = host.clock.nowSeconds() + 3.0;
  let names: string[] | null = null;
  for (;;) {
    try {
      names = host.editor.presetNames(attempt.setlist);
    } catch (error) {
      failAttempt(host, attempt, errorText(error));
      return null;
    }
    if (attempt.number < names.length && names[attempt.number] === attempt.name) {
      attempt.state = "ok";
      return names;
    }
    if (host.clock.nowSeconds() >= deadline) {
      attempt.state = "failed";
      return names;
    }
    host.clock.sleepSeconds(0.1);
  }
}

/** Applies the confirmed rename. */
function applyConfirmedRename(host: LiveHost, attempt: LivePresetRename, names: string[] | null): void {
  const currentSetlist = host.currentPreset.setlist;
  const currentNumber = host.currentPreset.preset;
  if (attempt.setlist === currentSetlist && attempt.number === currentNumber) {
    host.currentPreset.name = attempt.name;
    host.state.preset.name = attempt.name;
  }
  if (attempt.setlist === currentSetlist && names !== null) host.state.presets = [...names];
}
