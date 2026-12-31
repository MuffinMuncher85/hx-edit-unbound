// The preset drawer view model: its search, rows, pinned rows, setlist labels and look-at strip.

import { workbenchSetlistName } from "../../../domain/workbench";
import type { PresetListInput } from "./PresetNavigationListView";
import { isBlank, number3 } from "./PresetNavigationViewShared";

export interface PresetDrawerInput extends PresetListInput {
  query: string;
  queryText: string;
  pins: unknown;
  preset: { setlist?: number; number: number; name?: string } | null | undefined;
  lookingAt: number | null;
  isPinned: (number: number, setlist?: number | null) => boolean;
  canExpandPresets: () => boolean;
  expandIcon: () => string;
}

/** Returns the drawer key. */
function drawerKey(input: PresetDrawerInput): string {
  const { names, lists, shown, at, read, query, preset } = input;
  return JSON.stringify([
    "presets",
    names,
    at,
    query,
    input.queryText,
    preset?.setlist,
    input.pins,
    lists,
    shown,
    read.state,
    preset?.name,
  ]);
}

/** Implements the `drawerRow` helper in the preset navigation drawer view module. */
function drawerRow(index: number, input: PresetDrawerInput): Record<string, unknown> | null {
  const name = input.names[index] as string;
  const number = String(index).padStart(3, "0");
  if (input.query && !String(name).toLowerCase().includes(input.query) && !number.includes(input.query)) return null;
  const pinned = input.isPinned(index, input.shown);
  return {
    index,
    number,
    name: input.pendingRow(index, input.names),
    current: index === input.at,
    blank: isBlank(name),
    pinned,
    title: number + " " + name + (pinned ? " (pinned)" : ""),
  };
}

/** Implements the `drawerStrip` helper in the preset navigation drawer view module. */
function drawerStrip(input: PresetDrawerInput): Record<string, unknown> | null {
  const stripAt = input.lookingAt;
  if (stripAt === null || !input.preset) return null;
  return {
    lookedAtName: input.setlistName(stripAt),
    loadedName: number3(input.preset.number) + " " + (input.preset.name || ""),
    loadedSetlistName: input.setlistName(input.setlistOf),
    backLabel: "Back to " + input.setlistName(input.setlistOf),
    backIndex: input.setlistOf,
  };
}

/** Implements the `drawerData` helper in the preset navigation drawer view module. */
function drawerData(
  input: PresetDrawerInput,
  rows: Array<Record<string, unknown> | null>,
  pinnedRows: Array<Record<string, unknown> | null>,
  lists: string[],
  shown: number | null,
  read: { state: string; names: unknown[] },
  preset: PresetDrawerInput["preset"],
): Record<string, unknown> {
  return {
    headerSide: lists.length ? "" : preset && Number.isInteger(preset.setlist) ? input.setlistName(preset.setlist) : "",
    canExpand: input.canExpandPresets(),
    expandIcon: input.expandIcon(),
    setlists: lists.map((_name, index) => ({
      index,
      label: workbenchSetlistName(lists, index) + (index === input.setlistOf ? "  • loaded" : ""),
    })),
    shownSetlist: shown,
    shownName: input.setlistName(shown),
    setlistExists: !!lists.length,
    query: input.queryText,
    rows,
    pinnedRows,
    readState: read.state,
    wait: read.state === "failed",
    emptyText:
      read.state === "ok" && !rows.length && !pinnedRows.length
        ? input.names.length
          ? "No preset matches."
          : "Waiting for the setlist from HX Edit."
        : "",
    strip: drawerStrip(input),
    center: true,
  };
}

/** Builds the preset drawer. */
export function buildPresetDrawer(input: PresetDrawerInput): { key: string; data: Record<string, unknown> } {
  const { names, lists, shown, read, preset } = input;
  const key = drawerKey(input);
  const rows = names.map((_name, index) => drawerRow(index, input)).filter(Boolean);
  const pinnedRows = input.top.map((index) => drawerRow(index, input)).filter(Boolean);
  const data = drawerData(input, rows, pinnedRows, lists, shown, read, preset);
  return { key, data };
}
