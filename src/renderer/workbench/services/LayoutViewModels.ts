// Pure view-model builders for the layout service: the drawer definitions, menu, rail, drawer, mini and stage views.

import { WORKBENCH_LAYOUTS, workbenchRailOn, workbenchLibraryWords, workbenchSizes } from "../../../domain/workbench";
import type { ChainPath } from "../../../domain/workbench/chain/chain";
import type { Block } from "../../../shared/types/preset";
import type { WorkbenchViewState } from "../../../domain/workbench/chain/layout";
import type { LibraryRow } from "./LibraryService";
import {
  ICON,
  IR_BLOCK,
  IR_TINT,
  LAYOUT_NAMES,
  LEVELS_WHAT,
  RAIL_ICON,
  STAGE_BIG,
  STAGE_BIG_GEAR,
} from "./LayoutViewAssets";
import type { DrawerKind, LayoutSize, LayoutViewDeps, PendingTool, ThingInfo } from "./LayoutViewTypes";

function modeWord(deps: LayoutViewDeps, floor: string, demo: string): string {
  return deps.demo ? demo : floor;
}

export function createLayoutThings(deps: LayoutViewDeps): Record<string, ThingInfo> {
  const word = (floor: string, demo: string): string => modeWord(deps, floor, demo);
  return {
    presets: {
      title: "Presets",
      sub: "The whole setlist on one screen",
      icon: "presets",
      shrink: "Show as a side list",
      ready: true,
    },
    look: {
      title: "Floor look",
      sub: "What the Floor's own screen shows behind each block",
      half: "Focus screen backgrounds",
      icon: "floor",
      hint: "Click a block in the chain to see its kind here. Pick a kind, then a scene from the strip.",
      shrink: "Show under the chain",
    },
    level: {
      title: "Levels",
      sub: "Evens out the volume of your presets and snapshots",
      half: LEVELS_WHAT,
      icon: "level",
      hint: "The amp stays silent while it measures (the Floor plays to USB only). Nothing changes until you Apply.",
      shrink: "Show under the chain",
    },
    library: {
      title: "NAM library",
      sub: word("Every capture you have, on the Floor or only on this PC", "Offline captures and IRs in demo memory"),
      icon: "library",
    },
    tone: {
      title: "TONE3000",
      sub: word("Find captures and send them to the Floor", "Offline sample tones; no audio"),
      icon: "cloud",
    },
  };
}

export function createLayoutDrawers(deps: LayoutViewDeps): Record<string, DrawerKind> {
  const word = (floor: string, demo: string): string => modeWord(deps, floor, demo);
  return {
    captures: {
      title: "Captures",
      rail: "Captures",
      icon: "capture",
      search: "Search captures",
      tint: [176, 112, 224],
      tile: "nam-drop",
      drag: "capture-drag",
      hint: word("The captures on the Floor: drag one onto the chain", "Demo NAM captures: drag one onto the chain"),
      foot: 'Drag a capture onto a "+" to add a NAM block, or onto a NAM block to swap its capture. Click: put it on the selected NAM block. Drop .nam files here to add captures. Undo takes it back.',
      empty: word(
        "No captures on the Floor yet. Drop a .nam file here, or add some with the NAM library (in the rail).",
        "No demo captures are loaded yet. Drop a .nam file here to add one.",
      ),
      none: "No capture matches.",
      dropHint: word(
        "Drop .nam captures here to add them to the Floor",
        "Drop .nam captures here to add them to the demo",
      ),
      items: () => (deps.server.state?.captures as unknown as LibraryRow[] | undefined) || [],
      model: () => deps.server.catalog?.nam?.[0] || "",
      fits: (block) => deps.blockFacts.isNam(block),
      words: (item) => [item.name || "IR slot " + String(item.slot), deps.blockFacts.namKind(item)],
      kinds: true,
      swap: (block, item) => deps.ask("capture", { dsp: block.dsp, id: block.id, slot: item.slot }),
      add: (place, item) => {
        void deps.chainService.ask("add", { ...place, slot: item.slot });
      },
      select: "Select a NAM block first, or drag the capture onto the chain.",
    },
    irs: {
      title: "IRs",
      rail: "IRs",
      icon: "ir",
      search: "Search IRs",
      tint: IR_TINT,
      tile: "ir-drop",
      drag: "ir-drag",
      hint: word(
        "The Floor's IRs (without the captures' slots): drag one onto the chain",
        "Demo IR slots: drag one onto the chain",
      ),
      foot: 'Drag an IR onto a "+" to add an IR block, or onto an IR block to change its IR. Click: load it into the selected IR block. Drop .wav files here to add IRs. Undo takes it back.',
      empty: word(
        "No IRs on the Floor besides the captures. Drop a .wav IR here to add one.",
        "No demo IR slots are loaded yet. Drop a .wav IR here to add one.",
      ),
      none: "No IR matches.",
      dropHint: word("Drop .wav IRs here to add them to the Floor", "Drop .wav IRs here to add them to the demo"),
      items: () => (deps.server.state?.irs as unknown as LibraryRow[] | undefined) || [],
      model: () => IR_BLOCK,
      fits: (block) => deps.blockFacts.isIr(block),
      words: (item) => [item.name || "IR " + String(item.slot), "IR"],
      kinds: false,
      swap: (block, item) => deps.ask("ir", { dsp: block.dsp, id: block.id, slot: item.slot }),
      add: (place, item) => {
        void deps.chainService.ask("add", { ...place, symbol: IR_BLOCK, slot: item.slot });
      },
      select: "Select an IR block first, or drag the IR onto the chain.",
    },
  };
}

export function buildAppMenu(
  deps: LayoutViewDeps,
  layout: string,
  thumb: (kind: string) => string,
): Record<string, unknown> {
  const layouts = (
    [
      ["workbench", "A rail of tools, a big chain, knobs underneath.", "Default"],
      [
        "classicplus",
        "HX Edit’s own arrangement in the new look: lists on the left, the model list and sliders below.",
        "",
      ],
      ["stage", "Your gear standing on its scene, as Focus Mode shows it, with the controls docked below.", ""],
      ["classic", "HX Edit exactly as Line 6 made it.", ""],
    ] as Array<[string, string, string]>
  ).map(([name, words, tag]) => ({
    name,
    label: LAYOUT_NAMES[name],
    words,
    tag,
    ready: name === "classic" || WORKBENCH_LAYOUTS[name]?.built === true,
    on: name === layout,
    thumb: thumb(name),
  }));
  return {
    layouts,
    menuRow: !!deps.server.options.menuRow,
    menuBar: !!deps.server.options.menuBar,
    realNames: !!deps.server.options.realNames,
    checkLabel: modeWord(deps, "Check Floor slots", "Check Demo slots"),
  };
}

export interface RailState {
  layout: string;
  view: WorkbenchViewState;
  toolPopped: boolean;
  drawers: Record<string, DrawerKind>;
}

export function buildRailModel(deps: LayoutViewDeps, state: RailState): Record<string, unknown> {
  const { layout, view, toolPopped, drawers } = state;
  const button = (name: string, words: string, icon: string, cls: string, title: string): Record<string, unknown> => {
    const on = workbenchRailOn(view, name, layout);
    const out = name === "tone" && toolPopped;
    return {
      name,
      words,
      icon: RAIL_ICON[icon] || "",
      cls: [cls, on ? "on" : "", out ? "out" : ""].join(" ").trim(),
      title: out ? "TONE3000 is in its own window. Click to bring it back here, with what you heard." : title,
      on: !!on,
    };
  };
  if (layout === "classicplus") {
    return {
      ariaLabel: "Lists",
      hidden: false,
      items: [
        button("presets", "Presets", "presets", "", "The setlist’s presets"),
        button("captures", "Captures", "capture", "", drawers.captures?.hint || ""),
        button("irs", "IRs", "ir", "", drawers.irs?.hint || ""),
      ],
      tools: [
        button("tone", "TONE3000", "cloud", "plain", "Find captures on TONE3000"),
        button("look", "Floor look", "floor", "", "Floor look: in place of the Edit area"),
        ...(deps.server.options.level
          ? [button("level", "Levels", "level", "", "Levels: in place of the Edit area")]
          : []),
        button("library", "Library", "library", "", "The NAM library: every capture you have"),
      ],
    };
  }
  return {
    ariaLabel: "Library",
    hidden: true,
    tools: null,
    items: [
      button("presets", "Presets", "presets", "", "The setlist’s presets, beside the chain"),
      button("captures", "Captures", "capture", "", drawers.captures?.hint || ""),
      button("irs", "IRs", "ir", "", drawers.irs?.hint || ""),
      { sep: true },
      button("tone", "TONE3000", "cloud", "", "Find captures on TONE3000 (the whole work area)"),
      { sep: true },
      button("look", "Floor look", "floor", "un", "Floor look: under the chain"),
      ...(deps.server.options.level ? [button("level", "Levels", "level", "un", "Levels: under the chain")] : []),
      button("library", "Library", "library", "un", "The NAM library: every capture you have (the whole work area)"),
    ],
  };
}

export interface DrawerBuildState {
  drawer: string;
  kind: DrawerKind;
  all: LibraryRow[];
  inUse: number | null | undefined;
  capKind: string;
  capQuery: string;
  capQueryText: string;
}

export function buildDrawerModel(
  deps: LayoutViewDeps,
  state: DrawerBuildState,
): { capKind: string; data: Record<string, unknown> } {
  const { drawer, kind, all, inUse, capQuery, capQueryText } = state;
  let { capKind } = state;
  const groupOf = (item: LibraryRow): string => (kind.kinds ? deps.blockFacts.namKind(item) : "");
  const groups = kind.kinds ? deps.blockFacts.namKinds().map((group) => group.name) : [""];
  const counts = new Map<string, number>();
  for (const item of all) counts.set(groupOf(item), (counts.get(groupOf(item)) || 0) + 1);
  if (capKind && !counts.has(capKind)) capKind = "";
  const shown = all.filter(
    (item) =>
      (!capKind || groupOf(item) === capKind) && (!capQuery || String(item.name).toLowerCase().includes(capQuery)),
  );
  const rowData = (item: LibraryRow): Record<string, unknown> => {
    const [name, sub] = kind.words(item);
    return {
      item,
      name,
      sub,
      on: item.slot === inUse,
      slotText: item.slot === inUse ? "in use" : "slot " + String(item.slot),
      title: name + " (IR slot " + String(item.slot) + ")",
      pictureUrls: drawer === "captures" ? deps.blockFacts.captureUrls(item) : [],
    };
  };
  const sections = groups
    .map((group) => {
      const rows = shown.filter((item) => groupOf(item) === group);
      return rows.length ? { group: group || "", rows: rows.map(rowData) } : null;
    })
    .filter(Boolean);
  const said = workbenchLibraryWords(
    drawer === "captures" ? deps.server.library : null,
    all.length,
    shown.length,
    kind,
  );
  const data = {
    which: drawer,
    title: kind.title,
    countText: all.length + modeWord(deps, " on the Floor", " in the demo"),
    search: kind.search,
    query: capQueryText,
    kinds: kind.kinds,
    chips: kind.kinds
      ? [
          { group: "", label: "All", count: all.length, on: !capKind },
          ...groups
            .filter((group) => counts.has(group))
            .map((group) => ({ group, label: group, count: counts.get(group), on: capKind === group })),
        ]
      : [],
    rows: sections,
    trouble: said.trouble || "",
    empty: said.empty || "",
    foot: kind.foot,
    dropHint: kind.dropHint,
    canManage: drawer === "captures",
    expandIcon: ICON.expand,
    irIcon: RAIL_ICON.ir,
  };
  return { capKind, data };
}

export function buildMiniModel(
  deps: LayoutViewDeps,
  state: { now: Block | null; aim: Block | null; rows: Array<{ dsp: number; blocks: Block[] }> },
): { key: string; model: Array<Record<string, unknown>> } {
  const { now, aim, rows } = state;
  const model = rows.map((row) => ({
    dsp: row.dsp,
    blocks: row.blocks.map((block) => ({
      block,
      name: deps.blockFacts.title(block),
      pictures: deps.blockFacts.pictures(block),
      tint: deps.blockFacts.tint(block),
      enabled: !!block.enabled,
      on: sameBlock(block, now),
      tgt: sameBlock(block, aim),
    })),
  }));
  const key = JSON.stringify(
    model.map((row) =>
      row.blocks.map((block) => [
        block.block.id,
        block.block.model,
        block.block.slot,
        block.enabled,
        block.on,
        block.tgt,
      ]),
    ),
  );
  return { key, model };
}

export function buildStageSizes(
  paths: ChainPath[],
  board: { clientWidth: number; clientHeight: number } | null,
): LayoutSize {
  const lanes = (paths || []).reduce((n, p) => n + (p.b ? 2 : 1), 0) || 2;
  const room = Math.max(220, (board ? board.clientHeight : 400) - 64 - 18 * Math.max(0, (paths || []).length - 1));
  const most = 170 * Math.max(1, Math.min(1.5, (board ? board.clientWidth : 1200) / 1500));
  const H = Math.round(Math.max(52, Math.min(most, room / lanes - 44)));
  return {
    YA: H + 8,
    YB: 2 * H + 52,
    TILE_H: H + 30,
    TILE_TOP: H,
    TILE_W: Math.round(Math.max(76, H * 1.15)),
    TAG: 104,
  };
}

export function buildGearClass(deps: LayoutViewDeps, block: Block): string[] {
  const taken = deps.blockFacts.capture(block);
  const big = taken
    ? STAGE_BIG_GEAR.has(String(taken.gear))
    : STAGE_BIG.has(String(deps.blockFacts.model(block).key || ""));
  return ["gear", big ? "big" : "small"];
}

export function buildStagePictures(deps: LayoutViewDeps, block: Block): string[] {
  const given = deps.lookService.givenPicture(block);
  const own = deps.blockFacts.pictures(block);
  const catalog = deps.server.catalog as { pictures?: Record<string, { urls?: string[] }> } | null;
  const urls = given ? catalog?.pictures?.[given]?.urls || [] : [];
  const taken = deps.blockFacts.capture(block);
  const small = taken && taken.icon && !given ? 120 : 240;
  const big = deps.chainService.tileTop * deps.pixelRatio() > small;
  return big ? urls.concat(own) : urls.slice().reverse().concat(own.slice().reverse());
}

export function buildToolCard(
  deps: LayoutViewDeps,
  things: Record<string, ThingInfo>,
  layout: string,
  half: string,
): PendingTool | null {
  const thing = things[half];
  if (!thing) return null;
  return {
    half,
    title: thing.title,
    line: thing.half,
    hint: thing.hint,
    icon: RAIL_ICON[thing.icon] || "",
    canExpand: (workbenchSizes(layout)[half] || []).includes("full"),
    demo: deps.demo,
    look: half === "look" && deps.server.look ? deps.lookService.buildModel() : null,
  };
}

function sameBlock(
  a: { dsp?: number; id?: string } | null | undefined,
  b: { dsp?: number; id?: string } | null | undefined,
): boolean {
  return !!a && !!b && a.dsp === b.dsp && a.id === b.id;
}

export function buildViewHeaderAction(
  things: Record<string, ThingInfo>,
  layout: string,
  full: string | null | undefined,
  sub?: string,
): { type: "view-header"; header: Record<string, unknown> | null } | null {
  if (!full) return { type: "view-header", header: null };
  const thing = things[full];
  if (!thing) return null;
  const more = (workbenchSizes(layout)[full] || []).length > 1;
  return {
    type: "view-header",
    header: {
      title: thing.title,
      sub: sub === undefined ? thing.sub : sub,
      canShrink: more,
      shrinkWords: thing.shrink || "",
      shrinkIcon: ICON.shrink,
      backIcon: ICON.back,
    },
  };
}
