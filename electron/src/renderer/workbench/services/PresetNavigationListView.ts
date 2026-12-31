// The preset list view model (the top bar's dropdown): pinned rows, setlist tabs and read state.

import { workbenchSetlistCount, workbenchSetlistName } from "../../../domain/workbench";

export interface PresetListInput {
  names: unknown[];
  lists: string[];
  shown: number | null;
  setlistOf: number | null;
  at: number;
  top: number[];
  read: { state: string; names: unknown[] };
  seenNames: Record<number, unknown[]>;
  left: number;
  pendingRow: (index: number, names: unknown[]) => string;
  setlistName: (index: number | null | undefined) => string;
}

/** Lists the key. */
function listKey(input: PresetListInput): string {
  const { names, lists, shown, setlistOf, at, top, read, seenNames } = input;
  return JSON.stringify([
    at,
    top,
    names,
    lists,
    shown,
    setlistOf,
    read.state,
    lists.map((_name, i) => workbenchSetlistCount(seenNames[i])),
  ]);
}

/** Lists the row. */
function listRow(index: number, pinned: boolean, input: PresetListInput): Record<string, unknown> {
  return {
    index,
    pinned: !!pinned,
    current: index === input.at,
    number: String(index).padStart(3, "0"),
    name: input.pendingRow(index, input.names),
    title: pinned ? "Pinned" : "",
  };
}

/** Implements the `setlistRows` helper in the preset navigation list view module. */
function setlistRows(input: PresetListInput): Record<string, unknown>[] {
  const { lists, shown, setlistOf, seenNames } = input;
  return lists.map((_name, index) => ({
    index,
    name: workbenchSetlistName(lists, index),
    shown: index === shown,
    loaded: index === setlistOf,
    count: index === setlistOf ? null : workbenchSetlistCount(seenNames[index]),
  }));
}

/** Builds the preset list. */
export function buildPresetList(input: PresetListInput): { key: string; list: Record<string, unknown> } {
  const { names, lists, shown, read } = input;
  const key = listKey(input);
  const list = {
    left: input.left,
    two: lists.length > 0,
    pinnedRows: input.top.map((index) => listRow(index, true, input)),
    rows: names.map((_name, index) => listRow(index, false, input)),
    setlists: setlistRows(input),
    shownName: input.setlistName(shown),
    shownIndex: shown,
    readState: read.state,
    wait: read.state === "ok" ? null : { failed: read.state === "failed" },
  };
  return { key, list };
}
