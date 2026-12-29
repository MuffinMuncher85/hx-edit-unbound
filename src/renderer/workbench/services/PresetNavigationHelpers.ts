// Pure state accessors for preset navigation: preset names, setlists and the loaded preset's list.

import type { PendingName } from "../../../domain/workbench/presets/names";
import type { SavedMark } from "../../../domain/workbench/presets/save-state";
import { workbenchSetlistName, workbenchUnsaved } from "../../../domain/workbench";
import type { ServerSnapshot } from "./ServerSnapshotStore";

type State = ServerSnapshot["state"];
type LoadedNames = { setlist: number | null; names: unknown[] | null };

export function presetWordOf(state: State): string {
  const preset = state?.preset;
  return preset ? preset.setlist + ":" + preset.number : "";
}

export function pendingHereOf(pending: PendingName | null, word: string): PendingName | null {
  return pending && pending.key === word ? pending : null;
}

export function presetShownNameOf(state: State, pending: PendingName | null): string {
  return pending ? pending.name : String((state?.preset && state?.preset.name) || "");
}

export function pendingRowOf(
  index: number,
  names: unknown[],
  state: State,
  lookingAt: number | null,
  pending: PendingName | null,
): string {
  return lookingAt === null && pending && state?.preset && index === state.preset.number
    ? pending.name + " (not saved)"
    : String(names[index]);
}

export function setlistOfState(state: State): number | null {
  const preset = state?.preset;
  return preset && Number.isInteger(preset.setlist) ? preset.setlist : null;
}

export function setlistNamesOf(state: State): string[] {
  const setlists = state?.setlists as { names?: unknown } | undefined;
  return setlists && Array.isArray(setlists.names) ? (setlists.names as string[]) : [];
}

export function loadedPresetsOf(state: State, loadedNames: LoadedNames, setlistOf: number | null): unknown[] | null {
  if (Array.isArray(state?.presets) && state.presets.length) return state.presets as unknown[];
  return loadedNames.setlist !== null && loadedNames.setlist === setlistOf ? loadedNames.names : null;
}

export function lookingAtOf(lookAt: number | null, setlistOf: number | null): number | null {
  return lookAt !== null && lookAt !== setlistOf ? lookAt : null;
}

export function shownSetlistOf(lookAt: number | null, setlistOf: number | null): number | null {
  return lookingAtOf(lookAt, setlistOf) ?? setlistOf;
}

export function namesInOf(
  state: State,
  loadedNames: LoadedNames,
  setlist: number | null,
  setlistOf: number | null,
): { state: string; names: unknown[] } {
  if (setlist === setlistOf) {
    const names = loadedPresetsOf(state, loadedNames, setlistOf);
    return { state: names ? "ok" : "reading", names: names || [] };
  }
  const looked = state?.looking as { setlist?: number; state?: string; names?: unknown[] } | null | undefined;
  if (looked && looked.setlist === setlist) {
    return {
      state: looked.state || "reading",
      names: looked.state === "ok" && Array.isArray(looked.names) ? looked.names : [],
    };
  }
  return { state: "reading", names: [] };
}

export function unsavedOf(state: State, word: string, savedMark: SavedMark): boolean {
  return !!state && workbenchUnsaved(state.undoAt, word, savedMark);
}

export function changedHereOf(
  state: State,
  word: string,
  savedMark: SavedMark,
  pendingName: PendingName | null,
): boolean {
  return unsavedOf(state, word, savedMark) || !!pendingHereOf(pendingName, word);
}

export function setlistNameOf(state: State, index: number | null | undefined): string {
  return workbenchSetlistName(setlistNamesOf(state), index);
}

export function presetListAtOf(state: State, lookAt: number | null): number {
  return lookingAtOf(lookAt, setlistOfState(state)) === null && state?.preset ? state.preset.number : -1;
}

export function pinnedInOf(
  names: unknown[],
  setlist: number | null,
  isPinned: (number: number, setlist?: number | null) => boolean,
): number[] {
  return names.map((_name, number) => number).filter((number) => isPinned(number, setlist));
}
