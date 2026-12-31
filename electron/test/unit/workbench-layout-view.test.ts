import { describe, expect, it, vi } from "vitest";

import { BlockFactsService } from "../../src/renderer/workbench/services/BlockFactsService";
import {
  IR_BLOCK,
  IR_TINT,
  LAYOUT_NAMES,
  layoutThumb,
  RAIL_ICON,
  STAGE_BIG,
  STAGE_BIG_GEAR,
  TOOL_WAIT_MS,
} from "../../src/renderer/workbench/services/LayoutViewAssets";
import {
  buildAppMenu,
  buildDrawerModel,
  buildGearClass,
  buildMiniModel,
  buildRailModel,
  buildStagePictures,
  buildStageSizes,
  buildToolCard,
  buildViewHeader,
  createLayoutDrawers,
  createLayoutThings,
} from "../../src/renderer/workbench/services/LayoutViewModels";
import type { DrawerKind, LayoutViewDeps } from "../../src/renderer/workbench/services/LayoutViewTypes";
import type { ServerSnapshot } from "../../src/renderer/workbench/services/ServerSnapshotStore";
import { ampBlock, delayBlock, irBlock, namBlock, viewFacts, viewServer } from "./fixtures/workbenchView";
import type { Block } from "../../src/shared/types/preset";

interface LayoutHarness {
  deps: LayoutViewDeps;
  server: ServerSnapshot;
  facts: BlockFactsService;
  dispatch: ReturnType<typeof vi.fn>;
  ask: ReturnType<typeof vi.fn>;
  chainAsk: ReturnType<typeof vi.fn>;
  givenPicture: ReturnType<typeof vi.fn>;
  buildModel: ReturnType<typeof vi.fn>;
}

function harness(overrides: Parameters<typeof viewFacts>[0] = {}, demo = false): LayoutHarness {
  const { server, facts } = viewFacts(overrides);
  const dispatch = vi.fn();
  const ask = vi.fn();
  const chainAsk = vi.fn();
  const givenPicture = vi.fn((): string | null => null);
  const buildModel = vi.fn(() => ({ look: true }));
  const deps = {
    server,
    dispatch,
    ask,
    demo,
    blockFacts: facts,
    chainService: { tileTop: 40, ask: chainAsk },
    inspectorService: {},
    levelsService: {},
    lookService: {
      givenPicture,
      buildModel,
      presetLook: () => ({ name: "Clean", scene: "studio" }),
      usableScene: (name: string | null | undefined) => (name ? name : null),
      blockScene: () => ({ name: null, from: "default" }),
      defaultSceneOf: () => "studio",
    },
    toneService: {},
    presetService: {},
    libraryService: {},
    measureBoard: () => ({ clientWidth: 1200, clientHeight: 800 }),
    frameRect: () => ({ x: 0, y: 0, w: 100, h: 100 }),
    pixelRatio: () => 1,
  } as unknown as LayoutViewDeps;
  return { deps, server, facts, dispatch, ask, chainAsk, givenPicture, buildModel };
}

function captureBlock(gear: string | undefined): Block {
  return {
    dsp: 0,
    id: "block2",
    model: "nam",
    slot: 3,
    path: 0,
    position: 1,
    enabled: true,
    ...(gear ? { gear } : {}),
  };
}

describe("layout things and drawers", () => {
  it("describes the tools in floor and demo wording", () => {
    const floor = createLayoutThings(harness().deps);
    expect(Object.keys(floor).sort()).toEqual(["level", "library", "look", "presets", "tone"]);
    expect(floor.presets).toMatchObject({ title: "Presets", ready: true, icon: "presets" });
    expect(floor.library?.sub).toBe("Every capture you have, on the Floor or only on this PC");
    expect(floor.tone?.sub).toBe("Find captures and send them to the Floor");
    expect(floor.look?.shrink).toBe("Show under the chain");
    const demo = createLayoutThings(harness({}, true).deps);
    expect(demo.library?.sub).toBe("Offline captures and IRs in demo memory");
    expect(demo.tone?.sub).toBe("Offline sample tones; no audio");
    expect(IR_TINT).toEqual([242, 48, 145]);
    expect(TOOL_WAIT_MS).toBe(6000);
    expect(LAYOUT_NAMES.stage).toBe("Rig on stage");
    expect(STAGE_BIG.has("amp")).toBe(true);
    expect(STAGE_BIG_GEAR.has("amp-cab")).toBe(true);
    expect(Object.keys(RAIL_ICON)).toContain("floor");
  });

  it("lets the capture and IR drawers list, match and act on slots", () => {
    const h = harness({
      blocks: [ampBlock, namBlock, irBlock],
      selected: { dsp: 0, id: "block2" },
      captures: [{ slot: 3, name: "My Capture", icon: "abc", gear: "amp" }],
      irs: [{ slot: 5, name: "My IR" }],
    });
    const drawers = createLayoutDrawers(h.deps);
    const captures = drawers.captures as DrawerKind;
    const irs = drawers.irs as DrawerKind;
    expect(captures).toMatchObject({ title: "Captures", icon: "capture", tile: "nam-drop", kinds: true });
    expect(irs).toMatchObject({ title: "IRs", icon: "ir", tile: "ir-drop", kinds: false });
    expect(captures.items()).toEqual([{ slot: 3, name: "My Capture", icon: "abc", gear: "amp" }]);
    expect(irs.items()).toEqual([{ slot: 5, name: "My IR" }]);
    expect(captures.model()).toBe("nam");
    expect(irs.model()).toBe(IR_BLOCK);
    expect(captures.fits(namBlock)).toBe(true);
    expect(captures.fits(ampBlock)).toBe(false);
    expect(irs.fits(irBlock)).toBe(true);
    expect(irs.fits(ampBlock)).toBe(false);
    expect(captures.words({ slot: 3, name: "My Capture", gear: "amp" })).toEqual(["My Capture", "NAM Amp"]);
    expect(captures.words({ slot: 4 })).toEqual(["IR slot 4", "NAM Pedal"]);
    expect(irs.words({ slot: 5, name: "My IR" })).toEqual(["My IR", "IR"]);
    expect(irs.words({ slot: 6 })).toEqual(["IR 6", "IR"]);
    captures.swap(namBlock, { slot: 3 });
    expect(h.ask).toHaveBeenCalledWith("capture", { dsp: 0, id: "block2", slot: 3 });
    irs.swap(irBlock, { slot: 5 });
    expect(h.ask).toHaveBeenCalledWith("ir", { dsp: 0, id: "block3", slot: 5 });
    captures.add({ dsp: 0, lane: 0, place: 2 }, { slot: 3 });
    expect(h.chainAsk).toHaveBeenCalledWith("add", { dsp: 0, lane: 0, place: 2, slot: 3 });
    irs.add({ dsp: 1, lane: 0, place: 2 }, { slot: 5 });
    expect(h.chainAsk).toHaveBeenCalledWith("add", { dsp: 1, lane: 0, place: 2, symbol: IR_BLOCK, slot: 5 });
    expect(captures.select).toContain("Select a NAM block");
    expect(irs.select).toContain("Select an IR block");
    expect(captures.empty).toContain("No captures on the Floor yet");
    expect(captures.hint).toContain("The captures on the Floor");
    expect(captures.dropHint).toContain("Floor");
    expect(irs.empty).toContain("No IRs on the Floor");
    expect(captures.none).toBe("No capture matches.");
    const demo = createLayoutDrawers(harness({}, true).deps);
    expect(demo.captures?.empty).toContain("No demo captures");
    expect(demo.irs?.dropHint).toContain("demo");
  });

  it("shows the store list and its version label in the Captures drawer", () => {
    const h = harness({
      selected: { dsp: 0, id: "block2" },
      blocks: [namBlock],
      captures: [
        {
          slot: 3,
          id: "capture-id",
          name: "My Capture",
          icon: "abc",
          gear: "amp",
          storage: "store",
          variant: "original",
        },
      ],
    });
    const kind = createLayoutDrawers(h.deps).captures as DrawerKind;
    expect(kind.items()).toEqual([
      expect.objectContaining({ slot: 3, name: "My Capture", storage: "store", variant: "original" }),
    ]);
    expect(kind.words({ slot: 3, name: "My Capture", gear: "amp", storage: "store", variant: "original" })).toEqual([
      "My Capture",
      "NAM Amp · A2 Lite",
    ]);
    const built = buildDrawerModel(h.deps, {
      drawer: "captures",
      kind,
      all: kind.items(),
      inUse: null,
      capKind: "",
      capQuery: "",
      capQueryText: "",
    });
    const sections = built.data.rows as Array<{ group: string; rows: Array<Record<string, unknown>> }>;
    expect(sections[0]?.rows[0]).toMatchObject({
      name: "My Capture",
      sub: "NAM Amp · A2 Lite",
      slotText: "store 3",
      title: "My Capture (Store number 3)",
    });
  });

  it("builds the app menu with ready layouts and thumbs", () => {
    const h = harness({ options: { menuRow: true, menuBar: true, realNames: true } });
    const menu = buildAppMenu(h.deps, "stage", (kind) => layoutThumb(kind));
    expect(menu).toMatchObject({ menuRow: true, menuBar: true, realNames: true, checkLabel: "Check Floor slots" });
    const layouts = menu.layouts as Array<Record<string, unknown>>;
    expect(layouts.map((entry) => entry.name)).toEqual(["workbench", "classicplus", "stage", "classic"]);
    expect(layouts.every((entry) => entry.ready === true)).toBe(true);
    expect(layouts.find((entry) => entry.name === "workbench")).toMatchObject({ tag: "Default" });
    expect(layouts.find((entry) => entry.name === "stage")?.on).toBe(true);
    expect(String(layouts[0]?.thumb)).toContain("<svg");
    expect(buildAppMenu(harness({}, true).deps, "workbench", () => "").checkLabel).toBe("Check Demo slots");
    expect(layoutThumb("workbench")).toContain("<svg");
    expect(layoutThumb("unknown")).toContain('aria-hidden="true"');
  });

  it("builds the classicplus rail and the main rail with their on and popped states", () => {
    const h = harness({ options: { level: true } });
    const classic = buildRailModel(h.deps, {
      layout: "classicplus",
      view: { drawer: "presets", half: "", full: "" },
      toolPopped: true,
      drawers: { captures: { hint: "Capture hint" } as DrawerKind, irs: { hint: "IR hint" } as DrawerKind },
    });
    expect(classic).toMatchObject({ ariaLabel: "Lists", hidden: false });
    const items = classic.items as Array<Record<string, unknown>>;
    expect(items.map((item) => item.name)).toEqual(["presets", "captures", "irs"]);
    expect(items[0]?.on).toBe(true);
    expect(items[1]?.title).toBe("Capture hint");
    const tools = classic.tools as Array<Record<string, unknown>>;
    expect(tools.map((item) => item.name)).toEqual(["tone", "look", "level", "library"]);
    expect(tools[0]).toMatchObject({ on: false, cls: "plain  out" });
    expect(tools[0]?.title).toContain("TONE3000 is in its own window");
    expect(h.server.options.level).toBe(true);

    const main = buildRailModel(h.deps, {
      layout: "workbench",
      view: { drawer: "", half: "look", full: "" },
      toolPopped: false,
      drawers: {},
    });
    expect(main).toMatchObject({ ariaLabel: "Library", hidden: true, tools: null });
    const mainItems = main.items as Array<Record<string, unknown>>;
    expect(mainItems.some((item) => item.sep === true)).toBe(true);
    expect(mainItems.find((item) => item.name === "look")).toMatchObject({ on: true, cls: "un on" });
    expect(mainItems.find((item) => item.name === "level")?.title).toBe("Levels: under the chain");
    const noLevel = buildRailModel(harness().deps, {
      layout: "workbench",
      view: { drawer: "", half: "", full: "library" },
      toolPopped: false,
      drawers: {},
    });
    expect((noLevel.items as Array<Record<string, unknown>>).some((item) => item.name === "level")).toBe(false);
  });

  it("builds the capture drawer sections, chips, pictures and empty words", () => {
    const h = harness({
      captures: [
        { slot: 3, name: "Clean Amp", icon: "abc", gear: "amp" },
        { slot: 4, name: "Dirty Pedal", icon: "", gear: "pedal" },
      ],
      selected: { dsp: 0, id: "block2" },
      blocks: [namBlock],
      library: { problem: { text: "Cannot read the library" } },
    });
    const drawers = createLayoutDrawers(h.deps);
    const kind = drawers.captures as DrawerKind;
    const all = kind.items();
    const built = buildDrawerModel(h.deps, {
      drawer: "captures",
      kind,
      all,
      inUse: 3,
      capKind: "",
      capQuery: "",
      capQueryText: "",
    });
    expect(built.capKind).toBe("");
    expect(built.data).toMatchObject({
      which: "captures",
      title: "Captures",
      countText: "2 on the Floor",
      query: "",
      kinds: true,
      trouble: "Cannot read the library",
      empty: "",
      canManage: true,
    });
    expect(built.data.chips).toEqual([
      { group: "", label: "All", count: 2, on: true },
      { group: "NAM Amp", label: "NAM Amp", count: 1, on: false },
      { group: "NAM Pedal", label: "NAM Pedal", count: 1, on: false },
    ]);
    const sections = built.data.rows as Array<{ group: string; rows: Array<Record<string, unknown>> }>;
    expect(sections.map((section) => section.group)).toEqual(["NAM Amp", "NAM Pedal"]);
    const first = sections[0]?.rows[0];
    expect(first).toMatchObject({
      name: "Clean Amp",
      sub: "NAM Amp",
      on: true,
      slotText: "in use",
      title: "Clean Amp (IR slot 3)",
      pictureUrls: ["https://pics.example/abc.png"],
    });
    const second = sections[1]?.rows[0];
    expect(second).toMatchObject({
      name: "Dirty Pedal",
      on: false,
      slotText: "slot 4",
      pictureUrls: [],
    });

    const filtered = buildDrawerModel(h.deps, {
      drawer: "captures",
      kind,
      all,
      inUse: 3,
      capKind: "NAM Pedal",
      capQuery: "dirty",
      capQueryText: "dirty",
    });
    expect(filtered.capKind).toBe("NAM Pedal");
    expect(filtered.data.query).toBe("dirty");
    expect((filtered.data.rows as unknown[]).length).toBe(1);
    const stale = buildDrawerModel(h.deps, {
      drawer: "captures",
      kind,
      all,
      inUse: null,
      capKind: "Missing",
      capQuery: "",
      capQueryText: "",
    });
    expect(stale.capKind).toBe("");
    expect((stale.data.chips as Array<Record<string, unknown>>)[0]?.on).toBe(true);
    const empty = buildDrawerModel(h.deps, {
      drawer: "captures",
      kind,
      all: [],
      inUse: null,
      capKind: "",
      capQuery: "",
      capQueryText: "",
    });
    expect(empty.data.empty).toBe("");
    expect((empty.data.rows as unknown[]).length).toBe(0);
  });

  it("builds the IR drawer without kind chips and with demo wording", () => {
    const h = harness({ irs: [{ slot: 5, name: "My IR" }] }, true);
    const drawers = createLayoutDrawers(h.deps);
    const kind = drawers.irs as DrawerKind;
    const built = buildDrawerModel(h.deps, {
      drawer: "irs",
      kind,
      all: kind.items(),
      inUse: 5,
      capKind: "NAM Amp",
      capQuery: "",
      capQueryText: "",
    });
    expect(built.capKind).toBe("");
    expect(built.data).toMatchObject({
      which: "irs",
      countText: "1 in the demo",
      kinds: false,
      chips: [],
      canManage: false,
    });
    const sections = built.data.rows as Array<{ group: string; rows: Array<Record<string, unknown>> }>;
    expect(sections[0]).toMatchObject({ group: "" });
    expect(sections[0]?.rows[0]).toMatchObject({ name: "My IR", sub: "IR", pictureUrls: [], on: true });
  });
});

describe("stage and mini views", () => {
  it("builds the mini chain with selection and target marks", () => {
    const h = harness({ blocks: [ampBlock, delayBlock] });
    const result = buildMiniModel(h.deps, {
      now: ampBlock,
      aim: delayBlock,
      rows: [
        { dsp: 0, blocks: [ampBlock] },
        { dsp: 1, blocks: [delayBlock] },
      ],
    });
    expect(result.model).toHaveLength(2);
    const first = (result.model[0]?.blocks as Array<Record<string, unknown>>)[0];
    expect(first).toMatchObject({
      name: "US Double Nrm",
      pictures: ["/assets/amp.png"],
      tint: [11, 22, 33],
      enabled: true,
      on: true,
      tgt: false,
    });
    expect(first?.block).toBe(ampBlock);
    expect((result.model[1]?.blocks as Array<Record<string, unknown>>)[0]).toMatchObject({
      name: "Simple Delay",
      enabled: false,
      on: false,
      tgt: true,
    });
    expect(JSON.parse(result.key)).toHaveLength(2);
    const empty = buildMiniModel(h.deps, { now: null, aim: null, rows: [] });
    expect(empty).toEqual({ key: "[]", model: [] });
  });

  it("sizes the stage for its lanes and board", () => {
    expect(buildStageSizes([], null)).toEqual({
      YA: 132,
      YB: 300,
      TILE_H: 154,
      TILE_TOP: 124,
      TILE_W: 143,
      TAG: 104,
    });
    const pathWithB = {
      dsp: 0,
      input: null,
      output: null,
      a: [],
      b: [],
      from: 0,
      to: 8,
      split: null,
      join: null,
      inputB: null,
      outputB: null,
      empty: true,
    };
    expect(buildStageSizes([pathWithB, { ...pathWithB, b: null }], { clientWidth: 500, clientHeight: 300 })).toEqual({
      YA: 60,
      YB: 156,
      TILE_H: 82,
      TILE_TOP: 52,
      TILE_W: 76,
      TAG: 104,
    });
  });

  it("classifies big and small gear from models and captures", () => {
    const h = harness({
      blocks: [ampBlock, delayBlock, captureBlock("amp")],
      captures: [{ slot: 3, name: "Cap", icon: "abc", gear: "amp" }],
    });
    expect(buildGearClass(h.deps, ampBlock)).toEqual(["gear", "big"]);
    expect(buildGearClass(h.deps, delayBlock)).toEqual(["gear", "small"]);
    expect(buildGearClass(h.deps, captureBlock("amp"))).toEqual(["gear", "big"]);
    const pedal = harness({
      blocks: [captureBlock("pedal")],
      captures: [{ slot: 3, name: "Cap", icon: "abc", gear: "pedal" }],
    });
    expect(buildGearClass(pedal.deps, captureBlock("pedal"))).toEqual(["gear", "small"]);
  });

  it("orders stage pictures by the given picture and the pixel size", () => {
    const h = harness({ blocks: [ampBlock] });
    h.givenPicture.mockReturnValue("picA");
    expect(buildStagePictures(h.deps, ampBlock)).toEqual(["/pic/a", "/assets/amp.png"]);
    h.givenPicture.mockReturnValue(null);
    expect(buildStagePictures(h.deps, ampBlock)).toEqual(["/assets/amp.png"]);
    const big = harness({ blocks: [ampBlock] });
    (big.deps as unknown as { pixelRatio: () => number }).pixelRatio = () => 10;
    big.givenPicture.mockReturnValue("picA");
    expect(buildStagePictures(big.deps, ampBlock)).toEqual(["/pic/a", "/assets/amp.png"]);
    const capture = harness({
      blocks: [namBlock],
      captures: [{ slot: 3, name: "Cap", icon: "abc", gear: "amp" }],
    });
    capture.givenPicture.mockReturnValue(null);
    expect(buildStagePictures(capture.deps, namBlock)).toEqual(["/assets/nam.png", "https://pics.example/abc.png"]);
  });

  it("builds the pending tool card and view header", () => {
    const h = harness({ look: { presets: {} } });
    const things = createLayoutThings(h.deps);
    expect(buildToolCard(h.deps, things, "workbench", "missing")).toBeNull();
    const look = buildToolCard(h.deps, things, "workbench", "look");
    expect(look).toMatchObject({
      title: "Floor look",
      line: things.look?.half,
      hint: things.look?.hint,
      icon: RAIL_ICON.floor,
      canExpand: true,
      demo: false,
      look: { look: true },
    });
    expect(h.buildModel).toHaveBeenCalled();
    const captures = buildToolCard(h.deps, things, "workbench", "captures");
    expect(captures).toBeNull();
    const noLook = buildToolCard(harness().deps, things, "workbench", "level");
    expect(noLook).toMatchObject({ look: null, canExpand: true });
    expect(buildViewHeader(things, "workbench", null)).toBeNull();
    expect(buildViewHeader(things, "workbench", undefined)).toBeNull();
    expect(buildViewHeader(things, "workbench", "missing")).toBeNull();
    expect(buildViewHeader(things, "workbench", "look", "Custom sub")).toMatchObject({
      title: "Floor look",
      sub: "Custom sub",
      canShrink: true,
      shrinkWords: things.look?.shrink,
      shrinkIcon: expect.any(String),
      backIcon: expect.any(String),
    });
    expect(buildViewHeader(things, "workbench", "library")).toMatchObject({
      title: "NAM library",
      canShrink: false,
      shrinkWords: "",
    });
  });

  it("builds an empty library drawer with its empty and no-match words", () => {
    const h = harness({ library: { problem: { text: "Cannot read" } } });
    const drawers = createLayoutDrawers(h.deps);
    const kind = drawers.captures as DrawerKind;
    const built = buildDrawerModel(h.deps, {
      drawer: "captures",
      kind,
      all: [],
      inUse: null,
      capKind: "",
      capQuery: "",
      capQueryText: "",
    });
    expect(built.data.trouble).toBe("Cannot read");
    expect(built.data.empty).toBe("");
    const healthy = harness({});
    const healthyDrawers = createLayoutDrawers(healthy.deps);
    const empty = buildDrawerModel(healthy.deps, {
      drawer: "captures",
      kind: healthyDrawers.captures as DrawerKind,
      all: [],
      inUse: null,
      capKind: "",
      capQuery: "",
      capQueryText: "",
    });
    expect(empty.data.empty).toContain("No captures on the Floor yet");
    const noMatch = buildDrawerModel(healthy.deps, {
      drawer: "captures",
      kind: healthyDrawers.captures as DrawerKind,
      all: [{ slot: 1, name: "One", gear: "amp" }],
      inUse: null,
      capKind: "",
      capQuery: "zzz",
      capQueryText: "zzz",
    });
    expect(noMatch.data.empty).toBe("No capture matches.");
  });
});

void viewServer;
void buildGearClass;
