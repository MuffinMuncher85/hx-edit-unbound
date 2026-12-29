// The whole-setlist grid view model: tabs, banks of preset cards, the loaded preset block and its chain.

import { sameBlock, workbenchSetlistName } from "../../../domain/workbench";
import type { Block } from "../../../shared/types/preset";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import type { PresetNavigationDeps } from "./PresetNavigationTypes";
import { STAR, isBlank, number3 } from "./PresetNavigationViewShared";

type State = NonNullable<ServerSnapshot["state"]>;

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

/** Returns the grid key. */
function gridKey(input: PresetGridInput, names: unknown[]): string {
  const { lists, shown, setlist, at, rows, now, state } = input;
  return JSON.stringify([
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
    input.read.state,
  ]);
}

/** Implements the `gridCards` helper in the preset navigation grid view module. */
function gridCards(input: PresetGridInput, names: unknown[]): Record<string, unknown>[] {
  const cards: Record<string, unknown>[] = [];
  names.forEach((name, number) => {
    const blank = isBlank(name);
    const query = input.gridQuery;
    if (input.hideBlank && blank && number !== input.at) return;
    const hit = !!query && (String(name).toLowerCase().includes(query) || number3(number).includes(query));
    cards.push({
      number,
      number3: number3(number),
      name: input.pendingRow(number, names),
      blank,
      on: number === input.at,
      hit,
      dim: !!query && !hit,
      pinned: input.isPinned(number, input.shown),
      title: number3(number) + " " + name + (number === input.at ? " (loaded)" : ": click to load it"),
      pinTitle: input.isPinned(number, input.shown)
        ? "Pinned: click to unpin"
        : "Pin it (it then sits at the top of the preset lists)",
    });
  });
  return cards;
}

/** Implements the `gridBanks` helper in the preset navigation grid view module. */
function gridBanks(cards: Record<string, unknown>[]): Record<string, unknown>[][] {
  const banks: Record<string, unknown>[][] = [[], []];
  for (const card of cards) banks[Math.floor((card["number"] as number) / 4) % 2]?.push(card);
  return banks;
}

/** Implements the `gridTabs` helper in the preset navigation grid view module. */
function gridTabs(input: PresetGridInput): Record<string, unknown>[] {
  return input.lists.map((_name, index) => ({
    index,
    label: workbenchSetlistName(input.lists, index),
    on: index === input.shown,
    loaded: index === input.setlist,
    title:
      index === input.setlist
        ? "The loaded preset’s setlist"
        : "Show " + workbenchSetlistName(input.lists, index) + "’s presets (nothing is loaded)",
  }));
}

/** Implements the `gridStrip` helper in the preset navigation grid view module. */
function gridStrip(input: PresetGridInput): Record<string, unknown> | null {
  const lookAt = input.lookingAt;
  const preset = input.state.preset;
  if (lookAt === null || !preset) return null;
  return {
    lookedAtName: input.setlistName(lookAt),
    loadedName: number3(preset.number) + " " + (preset.name || ""),
    loadedSetlistName: input.setlistName(input.setlist),
    backLabel: "Back to " + input.setlistName(input.setlist),
    backIndex: input.setlist,
  };
}

/** Returns the grid count text. */
function gridCountText(input: PresetGridInput, used: number, namesLength: number): string {
  const read = input.read;
  if (read.state === "reading") return "Reading " + input.setlistName(input.shown) + " from the Floor…";
  if (read.state === "failed") return "HX Edit did not give " + input.setlistName(input.shown) + "’s presets";
  if (namesLength) return used + " of " + namesLength + " in use";
  return "Waiting for the setlist from HX Edit";
}

/** Implements the `presetPaths` helper in the preset navigation grid view module. */
function presetPaths(
  deps: PresetNavigationDeps,
  input: PresetGridInput,
  rows: Array<{ dsp: number; blocks: Block[] }>,
): Record<string, unknown>[] {
  return rows.map((row) => ({
    dsp: row.dsp,
    blocks: row.blocks.map((block) => ({
      dsp: block.dsp,
      id: block.id,
      title: deps.blockFacts.title(block),
      tint: deps.blockFacts.tint(block),
      images: deps.blockFacts.pictures(block),
      off: !block.enabled,
      on: sameBlock(block, input.now),
      target: sameBlock(block, input.toneTarget()),
    })),
  }));
}

/** Implements the `presetMeters` helper in the preset navigation grid view module. */
function presetMeters(dsp: ServerSnapshot["dsp"]): Array<{ share: number | null; width: number }> {
  return [0, 1].map((k) => {
    const meter = dsp && (dsp[k] as { used?: number; budget?: number } | undefined);
    const share =
      meter && typeof meter.used === "number" && meter.budget ? Math.round((100 * meter.used) / meter.budget) : null;
    return { share, width: Math.min(100, share || 0) };
  });
}

/** Implements the `presetSnapshots` helper in the preset navigation grid view module. */
function presetSnapshots(state: State): Record<string, unknown>[] {
  return (Array.isArray(state.snapshots) ? state.snapshots : []).map((name, i) => ({
    index: i,
    name: name || "Snapshot " + (i + 1),
    on: i === state.snapshot,
  }));
}

/** Implements the `gridPreset` helper in the preset navigation grid view module. */
function gridPreset(
  deps: PresetNavigationDeps,
  input: PresetGridInput,
  preset: NonNullable<State["preset"]>,
): Record<string, unknown> {
  return {
    number: number3(preset.number),
    setlistName: input.setlist === null ? null : input.setlistName(input.setlist),
    name: input.presetShownName() + (input.pendingHere() ? " (not saved)" : ""),
    changed: input.changedHere(),
    paths: presetPaths(deps, input, input.rows),
    meters: presetMeters(input.dsp),
    snapshots: presetSnapshots(input.state),
    pinned: input.isPinned(preset.number),
    pinIcon: STAR,
  };
}

/** Builds the preset grid. */
export function buildPresetGrid(
  deps: PresetNavigationDeps,
  input: PresetGridInput,
): { key: string; used: number; namesLength: number; grid: Record<string, unknown> } {
  const { names } = input.read;
  const state = input.state;
  const used = names.filter((name) => !isBlank(name)).length;
  const keyValue = gridKey(input, names);
  const cards = gridCards(input, names);
  const grid: Record<string, unknown> = {
    listsPresent: !!input.lists.length,
    tabs: gridTabs(input),
    tabsHidden: !input.lists.length,
    setname: input.lists.length || input.setlist === null ? "" : input.setlistName(input.setlist),
    setnameHidden: !!input.lists.length,
    mainClass: "main" + (input.lists.length ? " t" : "") + (input.lists.length && gridStrip(input) ? " s" : ""),
    query: input.gridQueryText,
    hideBlank: input.hideBlank,
    countText: gridCountText(input, used, names.length),
    strip: gridStrip(input),
    banks: gridBanks(cards),
    starIcon: STAR,
  };
  if (state.preset) grid["preset"] = gridPreset(deps, input, state.preset);
  return { key: keyValue, used, namesLength: names.length, grid };
}
