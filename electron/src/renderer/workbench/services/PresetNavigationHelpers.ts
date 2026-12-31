// Pure state accessors for preset navigation: preset names, setlists and the loaded preset's list.

import type { PendingName } from "../../../domain/workbench/presets/names";
import type { SavedMark } from "../../../domain/workbench/presets/save-state";
import { workbenchSetlistName, workbenchUnsaved } from "../../../domain/workbench";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import { metronomeDirtyState } from "./MetronomeDirtyState";

type State = ServerSnapshot["state"];
type LoadedNames = { setlist: number | null; names: unknown[] | null };

/** Implements the `presetWordOf` helper in the preset navigation helpers module. */
export function presetWordOf(state: State): string {
  const preset = state?.preset;
  return preset ? preset.setlist + ":" + preset.number : "";
}

/** Implements the `pendingHereOf` helper in the preset navigation helpers module. */
export function pendingHereOf(pending: PendingName | null, word: string): PendingName | null {
  return pending && pending.key === word ? pending : null;
}

/** Implements the `presetShownNameOf` helper in the preset navigation helpers module. */
export function presetShownNameOf(state: State, pending: PendingName | null): string {
  return pending ? pending.name : String((state?.preset && state?.preset.name) || "");
}

/** Implements the `pendingRowOf` helper in the preset navigation helpers module. */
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

/** Returns the setlist of state. */
export function setlistOfState(state: State): number | null {
  const preset = state?.preset;
  return preset && Number.isInteger(preset.setlist) ? preset.setlist : null;
}

/** Implements the `setlistNamesOf` helper in the preset navigation helpers module. */
export function setlistNamesOf(state: State): string[] {
  const setlists = state?.setlists as { names?: unknown } | undefined;
  return setlists && Array.isArray(setlists.names) ? (setlists.names as string[]) : [];
}

/** Implements the `loadedPresetsOf` helper in the preset navigation helpers module. */
export function loadedPresetsOf(state: State, loadedNames: LoadedNames, setlistOf: number | null): unknown[] | null {
  if (Array.isArray(state?.presets) && state.presets.length) return state.presets as unknown[];
  return loadedNames.setlist !== null && loadedNames.setlist === setlistOf ? loadedNames.names : null;
}

/** Implements the `lookingAtOf` helper in the preset navigation helpers module. */
export function lookingAtOf(lookAt: number | null, setlistOf: number | null): number | null {
  return lookAt !== null && lookAt !== setlistOf ? lookAt : null;
}

/** Implements the `shownSetlistOf` helper in the preset navigation helpers module. */
export function shownSetlistOf(lookAt: number | null, setlistOf: number | null): number | null {
  return lookingAtOf(lookAt, setlistOf) ?? setlistOf;
}

/** Implements the `namesInOf` helper in the preset navigation helpers module. */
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

/** Implements the `unsavedOf` helper in the preset navigation helpers module. */
export function unsavedOf(state: State, word: string, savedMark: SavedMark): boolean {
  return (!!state && workbenchUnsaved(state.undoAt, word, savedMark)) || metronomeDirtyState.isDirty(word);
}

/** Implements the `changedHereOf` helper in the preset navigation helpers module. */
export function changedHereOf(
  state: State,
  word: string,
  savedMark: SavedMark,
  pendingName: PendingName | null,
): boolean {
  return unsavedOf(state, word, savedMark) || !!pendingHereOf(pendingName, word);
}

/** Implements the `setlistNameOf` helper in the preset navigation helpers module. */
export function setlistNameOf(state: State, index: number | null | undefined): string {
  return workbenchSetlistName(setlistNamesOf(state), index);
}

/** Implements the `presetListAtOf` helper in the preset navigation helpers module. */
export function presetListAtOf(state: State, lookAt: number | null): number {
  return lookingAtOf(lookAt, setlistOfState(state)) === null && state?.preset ? state.preset.number : -1;
}

/** Implements the `pinnedInOf` helper in the preset navigation helpers module. */
export function pinnedInOf(
  names: unknown[],
  setlist: number | null,
  isPinned: (number: number, setlist?: number | null) => boolean,
): number[] {
  return names.map((_name, number) => number).filter((number) => isPinned(number, setlist));
}
