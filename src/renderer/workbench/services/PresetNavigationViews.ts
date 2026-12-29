// Pure view-model builders for preset navigation: the bar, transport, snapshots, lists, drawer and whole-setlist grid.

import { workbenchSetlistCount, workbenchSetlistName, sameBlock } from "../../../domain/workbench";
import type { Block } from "../../../shared/types/preset";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import type { PresetNavigationDeps } from "./PresetNavigationTypes";

type State = NonNullable<ServerSnapshot["state"]>;

const STAR =
  '<svg viewBox="0 0 16 16" class="star"><path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"/></svg>';

export function isBlank(name: unknown): boolean {
  return /^new preset$/i.test(String(name || "").trim());
}

export function number3(n: number | undefined): string {
  return String(n).padStart(3, "0");
}

export interface PresetBarInput {
  state: State;
  listed: boolean;
  number: string;
  name: string;
  nameTitle: string;
  setlist: string;
  edited: boolean;
}

export function buildPresetBar(input: PresetBarInput): Record<string, unknown> {
  return {
    hasPreset: !!input.state.preset,
    listed: input.listed,
    number: input.number,
    name: input.name,
    nameTitle: input.nameTitle,
    setlist: input.setlist,
    edited: input.edited,
  };
}

export function buildTransportModel(
  state: State,
  can: { undo?: boolean; redo?: boolean },
  undoBusy: boolean,
  redoBusy: boolean,
): Record<string, unknown> {
  return {
    undoDisabled: !can.undo,
    redoDisabled: !can.redo,
    undoBusy,
    redoBusy,
    tempo: typeof state.tempo === "number" ? state.tempo.toFixed(1) : null,
  };
}

export function buildSnapshotsModel(
  state: State,
  snapGroup: number | null,
  snapshotName: (index: number, saved: string) => string,
): Record<string, unknown> {
  const names = Array.isArray(state.snapshots) ? (state.snapshots as unknown as string[]) : [];
  const on = Number.isInteger(state.snapshot) ? (state.snapshot as number) : -1;
  const group = snapGroup ?? (on >= 4 ? 1 : 0);
  const first = group * 4;
  return {
    hidden: !names.length,
    group,
    items: names.slice(first, first + 4).map((saved, i) => {
      const index = first + i;
      const name = snapshotName(index, saved);
      return { index, name: name || "Snapshot " + (index + 1), on: index === on };
    }),
    more: names.length > 4,
    otherLabel: group ? "1–4" : "5–" + Math.min(8, names.length),
    otherTitle: "Show snapshots " + (group ? "1 to 4" : "5 to " + Math.min(8, names.length)),
  };
}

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

export function buildPresetList(input: PresetListInput): { key: string; list: Record<string, unknown> } {
  const { names, lists, shown, setlistOf, at, top, read, seenNames } = input;
  const key = JSON.stringify([
    at,
    top,
    names,
    lists,
    shown,
    setlistOf,
    read.state,
    lists.map((_name, i) => workbenchSetlistCount(seenNames[i])),
  ]);
  const row = (index: number, pinned: boolean): Record<string, unknown> => ({
    index,
    pinned: !!pinned,
    current: index === at,
    number: String(index).padStart(3, "0"),
    name: input.pendingRow(index, names),
    title: pinned ? "Pinned" : "",
  });
  const list = {
    left: input.left,
    two: lists.length > 0,
    pinnedRows: top.map((index) => row(index, true)),
    rows: names.map((_name, index) => row(index, false)),
    setlists: lists.map((_name, index) => ({
      index,
      name: workbenchSetlistName(lists, index),
      shown: index === shown,
      loaded: index === setlistOf,
      count: index === setlistOf ? null : workbenchSetlistCount(seenNames[index]),
    })),
    shownName: input.setlistName(shown),
    shownIndex: shown,
    readState: read.state,
    wait: read.state === "ok" ? null : { failed: read.state === "failed" },
  };
  return { key, list };
}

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

export function buildPresetDrawer(input: PresetDrawerInput): { key: string; data: Record<string, unknown> } {
  const { names, lists, shown, at, top, read, query, preset } = input;
  const key = JSON.stringify([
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
  const row = (index: number): Record<string, unknown> | null => {
    const name = names[index] as string;
    const number = String(index).padStart(3, "0");
    if (query && !String(name).toLowerCase().includes(query) && !number.includes(query)) return null;
    return {
      index,
      number,
      name: input.pendingRow(index, names),
      current: index === at,
      blank: isBlank(name),
      pinned: input.isPinned(index, shown),
      title: number + " " + name + (input.isPinned(index, shown) ? " (pinned)" : ""),
    };
  };
  const pinnedRows = top.map((index) => row(index)).filter(Boolean);
  const rows = names.map((_name, index) => row(index)).filter(Boolean);
  const stripAt = input.lookingAt;
  const strip =
    stripAt === null || !preset
      ? null
      : {
          lookedAtName: input.setlistName(stripAt),
          loadedName: number3(preset.number) + " " + (preset.name || ""),
          loadedSetlistName: input.setlistName(input.setlistOf),
          backLabel: "Back to " + input.setlistName(input.setlistOf),
          backIndex: input.setlistOf,
        };
  const data = {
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
        ? names.length
          ? "No preset matches."
          : "Waiting for the setlist from HX Edit."
        : "",
    strip,
    center: true,
  };
  return { key, data };
}

export interface PresetGridInput {
  state: State;
  lists: string[];
  shown: number | null;
  read: { state: string; names: unknown[] };
  setlist: number | null;
  at: number;
  rows: Array<{ dsp: number; blocks: Block[] }>;
  now: Block | null;
  pins: unknown;
  gridQuery: string;
  gridQueryText: string;
  hideBlank: boolean;
  unsaved: boolean;
  dsp: ServerSnapshot["dsp"];
  isPinned: (number: number, setlist?: number | null) => boolean;
  setlistName: (index: number | null | undefined) => string;
  lookingAt: number | null;
  pendingRow: (index: number, names: unknown[]) => string;
  presetShownName: () => string;
  pendingHere: () => boolean;
  changedHere: () => boolean;
  toneTarget: () => Block | null;
}

export function buildPresetGrid(
  deps: PresetNavigationDeps,
  input: PresetGridInput,
): { key: string; used: number; namesLength: number; grid: Record<string, unknown> } {
  const { lists, shown, read, setlist, at, rows, now, state } = input;
  const names = read.names;
  const preset = state.preset;
  const used = names.filter((name) => !isBlank(name)).length;
  const keyValue = JSON.stringify([
    names,
    at,
    setlist,
    input.pins,
    input.gridQuery,
    input.hideBlank,
    state.preset && state.preset.name,
    input.unsaved,
    state.snapshots,
    state.snapshot,
    input.dsp,
    JSON.stringify(rows.map((row) => row.blocks.map((block) => [block.id, block.model, block.slot, block.enabled]))),
    ((Array.isArray(state.captures) ? state.captures : []) as unknown as Array<{ slot?: number; icon?: string }>).map(
      (capture) => [capture.slot, capture.icon],
    ),
    now && [now.dsp, now.id],
    lists,
    shown,
    read.state,
  ]);
  const cards: Record<string, unknown>[] = [];
  names.forEach((name, number) => {
    const blank = isBlank(name);
    const query = input.gridQuery;
    if (input.hideBlank && blank && number !== at) return;
    const hit = !!query && (String(name).toLowerCase().includes(query) || number3(number).includes(query));
    cards.push({
      number,
      number3: number3(number),
      name: input.pendingRow(number, names),
      blank,
      on: number === at,
      hit,
      dim: !!query && !hit,
      pinned: input.isPinned(number, shown),
      title: number3(number) + " " + name + (number === at ? " (loaded)" : ": click to load it"),
      pinTitle: input.isPinned(number, shown)
        ? "Pinned: click to unpin"
        : "Pin it (it then sits at the top of the preset lists)",
    });
  });
  const banks: Record<string, unknown>[][] = [[], []];
  for (const card of cards) banks[Math.floor((card["number"] as number) / 4) % 2]?.push(card);
  const tabs = lists.map((_name, index) => ({
    index,
    label: workbenchSetlistName(lists, index),
    on: index === shown,
    loaded: index === setlist,
    title:
      index === setlist
        ? "The loaded preset’s setlist"
        : "Show " + workbenchSetlistName(lists, index) + "’s presets (nothing is loaded)",
  }));
  const lookAt = input.lookingAt;
  const strip =
    lookAt === null || !preset
      ? null
      : {
          lookedAtName: input.setlistName(lookAt),
          loadedName: number3(preset.number) + " " + (preset.name || ""),
          loadedSetlistName: input.setlistName(setlist),
          backLabel: "Back to " + input.setlistName(setlist),
          backIndex: setlist,
        };
  const grid: Record<string, unknown> = {
    listsPresent: !!lists.length,
    tabs,
    tabsHidden: !lists.length,
    setname: lists.length || setlist === null ? "" : input.setlistName(setlist),
    setnameHidden: !!lists.length,
    mainClass: "main" + (lists.length ? " t" : "") + (lists.length && strip ? " s" : ""),
    query: input.gridQueryText,
    hideBlank: input.hideBlank,
    countText:
      read.state === "reading"
        ? "Reading " + input.setlistName(shown) + " from the Floor…"
        : read.state === "failed"
          ? "HX Edit did not give " + input.setlistName(shown) + "’s presets"
          : names.length
            ? used + " of " + names.length + " in use"
            : "Waiting for the setlist from HX Edit",
    strip,
    banks,
    starIcon: STAR,
  };
  if (preset) {
    grid["preset"] = {
      number: number3(preset.number),
      setlistName: setlist === null ? null : input.setlistName(setlist),
      name: input.presetShownName() + (input.pendingHere() ? " (not saved)" : ""),
      changed: input.changedHere(),
      paths: rows.map((row) => ({
        dsp: row.dsp,
        blocks: row.blocks.map((block) => ({
          dsp: block.dsp,
          id: block.id,
          title: deps.blockFacts.title(block),
          tint: deps.blockFacts.tint(block),
          images: deps.blockFacts.pictures(block),
          off: !block.enabled,
          on: sameBlock(block, now),
          target: sameBlock(block, input.toneTarget()),
        })),
      })),
      meters: [0, 1].map((k) => {
        const meter = input.dsp && (input.dsp[k] as { used?: number; budget?: number } | undefined);
        const share =
          meter && typeof meter.used === "number" && meter.budget
            ? Math.round((100 * meter.used) / meter.budget)
            : null;
        return { share, width: Math.min(100, share || 0) };
      }),
      snapshots: (Array.isArray(state.snapshots) ? state.snapshots : []).map((name, i) => ({
        index: i,
        name: name || "Snapshot " + (i + 1),
        on: i === state.snapshot,
      })),
      pinned: input.isPinned(preset.number),
      pinIcon: STAR,
    };
  }
  return { key: keyValue, used, namesLength: names.length, grid };
}
