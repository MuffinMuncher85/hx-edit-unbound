// Pure view-model builders for the layout service: the drawer definitions, menu, rail, drawer, mini and stage views.

import { IR_BLOCK, IR_TINT, LEVELS_WHAT } from "./LayoutViewAssets";
import type { LibraryRow } from "./LibraryService";
import type { DrawerKind, LayoutViewDeps, ThingInfo } from "./LayoutViewTypes";
import { modeWord } from "./LayoutViewWords";

export { buildAppMenu } from "./LayoutViewMenu";
export { buildRailModel } from "./LayoutViewRailModels";
export { buildDrawerModel } from "./LayoutViewDrawerModels";
export { buildMiniModel, buildToolCard, buildViewHeader } from "./LayoutViewBuilders";
export { buildGearClass, buildStagePictures, buildStageSizes } from "./LayoutViewStageModels";

type Word = (floor: string, demo: string) => string;

const CAPTURE_VARIANT_NAMES: Readonly<Record<string, string>> = {
  original: "A2 Lite",
  light16: "Lite 16",
  light14: "Lite 14",
  pedal: "Pedal",
  full: "Full",
};

/** Implements the `modeThings` helper in the layout view models module. */
function modeThings(word: Word): Record<string, ThingInfo> {
  return {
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

/** Creates the layout things. */
export function createLayoutThings(deps: LayoutViewDeps): Record<string, ThingInfo> {
  /** Implements the `word` helper in the layout view models module. */
  const word: Word = (floor, demo) => modeWord(deps, floor, demo);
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
    ...modeThings(word),
  };
}

/** Builds the name and kind line for a captured row, including a stored version's block name. */
function captureWords(deps: LayoutViewDeps, item: LibraryRow): [string, string] {
  const kind = deps.blockFacts.namKind(item);
  const variant = typeof item.variant === "string" ? CAPTURE_VARIANT_NAMES[item.variant] : "";
  return [
    item.name || (item.storage === "store" ? "Store number " : "IR slot ") + String(item.slot),
    variant ? kind + " · " + variant : kind,
  ];
}

/** Implements the `captureDrawer` helper in the layout view models module. */
function captureDrawer(deps: LayoutViewDeps, word: Word): DrawerKind {
  return {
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
    /** Implements the `items` helper in the layout view models module. */
    items: () => (deps.server.state?.captures as unknown as LibraryRow[] | undefined) || [],
    /** Implements the `model` helper in the layout view models module. */
    model: () => deps.server.catalog?.nam?.[0] || "",
    /** Implements the `fits` helper in the layout view models module. */
    fits: (block) => deps.blockFacts.isNam(block),
    /** Implements the `words` helper in the layout view models module. */
    words: (item) => captureWords(deps, item),
    kinds: true,
    /** Implements the `swap` operation. */
    swap: (block, item) => deps.ask("capture", { dsp: block.dsp, id: block.id, slot: item.slot }),
    /** Implements the `add` operation. */
    add: (place, item) => {
      void deps.chainService.ask("add", { ...place, slot: item.slot });
    },
    select: "Select a NAM block first, or drag the capture onto the chain.",
  };
}

/** Implements the `irDrawer` helper in the layout view models module. */
function irDrawer(deps: LayoutViewDeps, word: Word): DrawerKind {
  return {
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
    /** Implements the `items` helper in the layout view models module. */
    items: () => (deps.server.state?.irs as unknown as LibraryRow[] | undefined) || [],
    /** Implements the `model` helper in the layout view models module. */
    model: () => IR_BLOCK,
    /** Implements the `fits` helper in the layout view models module. */
    fits: (block) => deps.blockFacts.isIr(block),
    /** Implements the `words` helper in the layout view models module. */
    words: (item) => [item.name || "IR " + String(item.slot), "IR"],
    kinds: false,
    /** Implements the `swap` operation. */
    swap: (block, item) => deps.ask("ir", { dsp: block.dsp, id: block.id, slot: item.slot }),
    /** Implements the `add` operation. */
    add: (place, item) => {
      void deps.chainService.ask("add", { ...place, symbol: IR_BLOCK, slot: item.slot });
    },
    select: "Select an IR block first, or drag the IR onto the chain.",
  };
}

/** Creates the layout drawers. */
export function createLayoutDrawers(deps: LayoutViewDeps): Record<string, DrawerKind> {
  /** Implements the `word` helper in the layout view models module. */
  const word: Word = (floor, demo) => modeWord(deps, floor, demo);
  return { captures: captureDrawer(deps, word), irs: irDrawer(deps, word) };
}
