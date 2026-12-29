// The shared preset list state assembly and the whole-setlist grid input for the navigation views.

import type { PendingName } from "../../../domain/workbench/presets/names";
import type { PresetGridInput } from "./PresetNavigationGridView";
import type { PresetNavigationDeps } from "./PresetNavigationTypes";
import type { PresetViewDeps } from "./PresetNavigationViewService";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import {
  changedHereOf,
  lookingAtOf,
  namesInOf,
  pendingRowOf,
  pinnedInOf,
  presetListAtOf,
  presetShownNameOf,
  presetWordOf,
  setlistNameOf,
  setlistNamesOf,
  setlistOfState,
  shownSetlistOf,
  unsavedOf,
} from "./PresetNavigationHelpers";

export interface PresetListState {
  state: ServerSnapshot["state"];
  lookAt: number | null;
  word: string;
  lists: string[];
  shown: number | null;
  read: { state: string; names: unknown[] };
  names: unknown[];
  at: number;
  top: number[];
  setlistOf: number | null;
}

export interface PresetGridQuery {
  query: string;
  queryText: string;
  hideBlank: boolean;
}

export function presetListState(deps: PresetNavigationDeps, source: PresetViewDeps): PresetListState {
  const state = deps.server.state;
  const lookAt = source.getLookAt();
  const word = presetWordOf(state);
  const lists = setlistNamesOf(state);
  const setlistOf = setlistOfState(state);
  const shown = shownSetlistOf(lookAt, setlistOf);
  const read = namesInOf(state, source.getLoadedNames(), shown, setlistOf);
  const names = read.names;
  const at = presetListAtOf(state, lookAt);
  const top = pinnedInOf(names, shown, source.isPinned);
  return { state, lookAt, word, lists, shown, read, names, at, top, setlistOf };
}

export function presetGridInput(
  deps: PresetNavigationDeps,
  source: PresetViewDeps,
  list: PresetListState,
  state: NonNullable<ServerSnapshot["state"]>,
  pending: PendingName | null,
  query: PresetGridQuery,
): PresetGridInput {
  const lookAt = lookingAtOf(list.lookAt, list.setlistOf);
  return {
    state,
    lists: list.lists,
    shown: list.shown,
    read: list.read,
    setlist: list.setlistOf,
    at: list.at,
    rows: deps.miniRows(),
    now: deps.blockFacts.current(),
    pins: deps.server.pins,
    gridQuery: query.query,
    gridQueryText: query.queryText,
    hideBlank: query.hideBlank,
    unsaved: unsavedOf(state, list.word, source.getSavedMark()),
    dsp: deps.server.dsp,
    isPinned: (number, owner) => source.isPinned(number, owner),
    setlistName: (index) => setlistNameOf(state, index),
    lookingAt: lookAt,
    pendingRow: (index, names) => pendingRowOf(index, names, state, lookAt, pending),
    presetShownName: () => presetShownNameOf(state, pending),
    pendingHere: () => !!pending,
    changedHere: () => changedHereOf(state, list.word, source.getSavedMark(), source.getPendingName()),
    toneTarget: () => deps.toneService.toneTarget(),
  };
}
