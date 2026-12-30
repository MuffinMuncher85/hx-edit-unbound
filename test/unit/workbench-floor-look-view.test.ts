import { describe, expect, it, vi } from "vitest";

import { runLookOp } from "../../src/renderer/workbench/services/FloorLookActions";
import type {
  FloorLookContext,
  FloorLookOp,
  FloorLookState,
} from "../../src/renderer/workbench/services/FloorLookContext";
import {
  blockPictureGrid,
  blockSceneGrid,
  kindPicture,
  sceneGridData,
} from "../../src/renderer/workbench/services/FloorLookGrid";
import { blockModel, defaultsModel, presetModel } from "../../src/renderer/workbench/services/FloorLookKindModels";
import { buildLookModel } from "../../src/renderer/workbench/services/FloorLookModel";
import { followLookBlock, lookPublishKey } from "../../src/renderer/workbench/services/FloorLookPublish";
import {
  blockScene,
  blocksOfKind,
  defaultSceneOf,
  factoryOf,
  givenPicture,
  keptLook,
  kindFor,
  kindKeyOf,
  kindLabel,
  look,
  lookBlock,
  lookBlockKey,
  lookKinds,
  lookPictures,
  ownPictureId,
  pictures,
  presetKey,
  presetLook,
  presetNumber,
  presetRef,
  sceneName,
  sceneThumb,
  scenes,
  usableScene,
} from "../../src/renderer/workbench/services/FloorLookQueries";
import { viewFacts } from "./fixtures/workbenchView";
import type { ServerSnapshot } from "../../src/renderer/workbench/services/ServerSnapshotStore";
import type { Block } from "../../src/shared/types/preset";

const lookState = {
  presets: {
    "0:1": {
      name: "Clean",
      scene: "studio",
      blocks: {
        amp: { scene: "stage", picture: "picA" },
        "slot:3": { picture: "picB" },
      },
    },
  },
  categories: [
    ["amp", "Amp blocks"],
    ["delay", "Delay blocks"],
  ],
  assign: { default: "studio", category: { amp: "studio", delay: "stage" } },
  factory: { default: "studio", category: { amp: "stage", delay: "studio" } },
} as Record<string, unknown>;

interface Harness {
  ctx: FloorLookContext;
  state: FloorLookState;
  server: ServerSnapshot;
  ask: ReturnType<typeof vi.fn>;
  setLookView: ReturnType<typeof vi.fn>;
  dispatchTool: ReturnType<typeof vi.fn>;
  modeWord: ReturnType<typeof vi.fn>;
}

function harness(
  options: {
    look?: Record<string, unknown> | null;
    blocks?: Block[];
    captures?: unknown[];
    selected?: { dsp: number; id: string } | null;
    state?: Partial<FloorLookState>;
    setlistOf?: () => number | null;
    floor?: unknown;
  } = {},
): Harness {
  const captures =
    options.captures === undefined
      ? [
          { slot: 3, name: "My Cap", icon: "abc", gear: "amp" },
          { slot: 4, name: "No icon" },
        ]
      : options.captures;
  const { facts, server } = viewFacts({
    blocks: options.blocks ?? [
      { dsp: 0, id: "block1", model: "amp", path: 0, position: 0, enabled: true },
      { dsp: 0, id: "block2", model: "nam", slot: 3, path: 0, position: 1, enabled: true },
      { dsp: 1, id: "block3", model: "delay", path: 0, position: 0, enabled: true },
    ],
    selected: options.selected === undefined ? { dsp: 0, id: "block1" } : options.selected,
    captures,
    look: options.look === undefined ? lookState : options.look,
    floor: options.floor,
  });
  const state: FloorLookState = {
    scope: "block",
    part: "scene",
    kind: "amp",
    find: "",
    followed: "",
    shown: "",
    ...(options.state ?? {}),
  };
  const ask = vi.fn();
  const setLookView = vi.fn();
  const dispatchTool = vi.fn();
  const modeWord = vi.fn((floor: string, demo: string) => demo);
  const ctx: FloorLookContext = {
    deps: {
      server,
      view: () => ({ drawer: "", half: "look", full: "" }),
      setLookView,
      dispatchTool,
      blockFacts: facts,
      ask,
      setlistOf: options.setlistOf ?? (() => server.state?.preset?.setlist ?? null),
      number3: (value) => String(value).padStart(3, "0"),
      modeWord,
      tabDot: (floor) => (floor ? "dot" : ""),
    },
    state,
  };
  return { ctx, state, server, ask, setLookView, dispatchTool, modeWord };
}

describe("Floor look queries", () => {
  it("resolves scenes, the preset look and the defaults", () => {
    const h = harness();
    expect(usableScene(h.ctx, "studio")).toBe("studio");
    expect(usableScene(h.ctx, "missing")).toBeNull();
    expect(usableScene(h.ctx, null)).toBeNull();
    expect(presetLook(h.ctx)).toBe((lookState.presets as Record<string, unknown>)["0:1"]);
    expect(defaultSceneOf(h.ctx, "default")).toBe("studio");
    expect(defaultSceneOf(h.ctx, "amp")).toBe("studio");
    expect(defaultSceneOf(h.ctx, "delay")).toBe("stage");
    expect(defaultSceneOf(h.ctx, "unknown")).toBe("studio");
    expect(sceneName(h.ctx, "studio")).toBe("Studio");
    expect(sceneName(h.ctx, "missing")).toBe("");
    expect(sceneThumb(h.ctx, "studio")).toBe("studio-small");
    expect(sceneThumb(h.ctx, "stage")).toBe("stage-1");
    expect(sceneThumb(h.ctx, "empty")).toBe("");
    expect(sceneThumb(h.ctx, "missing")).toBe("");
    expect(sceneThumb(h.ctx, null)).toBe("");
    expect(Object.keys(scenes(h.ctx))).toEqual(["studio", "stage", "empty"]);
    expect(Object.keys(pictures(h.ctx))).toEqual(["picA", "picB", "picC"]);
    expect(look(h.ctx)).toBe(lookState);
    const noCatalog = harness({ look: null });
    (noCatalog.server as { catalog: unknown }).catalog = null;
    expect(scenes(noCatalog.ctx)).toEqual({});
    expect(pictures(noCatalog.ctx)).toEqual({});
    expect(look(noCatalog.ctx)).toBeNull();
    expect(usableScene(noCatalog.ctx, "studio")).toBeNull();
  });

  it("finds a block's own scene, preset scene and default scene", () => {
    const h = harness();
    const amp = h.server.state!.blocks[0]!;
    const nam = h.server.state!.blocks[1]!;
    expect(blockScene(h.ctx, amp)).toEqual({ name: "stage", from: "own" });
    expect(blockScene(h.ctx, nam)).toEqual({ name: "studio", from: "preset" });
    const noLook = harness({ look: null });
    expect(blockScene(noLook.ctx, noLook.server.state!.blocks[2]!)).toEqual({ name: null, from: "default" });
    const noPresetLook = harness({
      look: { presets: {}, assign: { default: "studio", category: { delay: "stage" } } },
    });
    expect(blockScene(noPresetLook.ctx, noPresetLook.server.state!.blocks[2]!)).toEqual({
      name: "stage",
      from: "default",
    });
    const noWhole = harness({
      look: { presets: { "0:1": { name: "Clean", blocks: { amp: { scene: "studio" } } } } },
    });
    expect(blockScene(noWhole.ctx, noWhole.server.state!.blocks[0]!)).toEqual({ name: "studio", from: "own" });
    const sameOwn = harness({
      look: { presets: { "0:1": { name: "Clean", scene: "studio", blocks: { amp: { scene: "studio" } } } } },
    });
    expect(blockScene(sameOwn.ctx, sameOwn.server.state!.blocks[0]!)).toEqual({
      name: "studio",
      from: "preset",
    });
  });

  it("picks given and own pictures", () => {
    const h = harness();
    const amp = h.server.state!.blocks[0]!;
    const nam = h.server.state!.blocks[1]!;
    expect(givenPicture(h.ctx, amp)).toBe("picA");
    expect(givenPicture(h.ctx, nam)).toBe("picB");
    const unknown = { ...amp, model: "plain" };
    expect(givenPicture(h.ctx, unknown)).toBeNull();
    const plainLook = harness({
      look: { presets: { "0:1": { name: "Clean", blocks: { plain: { picture: "missing" } } } } },
    });
    expect(givenPicture(plainLook.ctx, unknown)).toBeNull();
    expect(ownPictureId(h.ctx, amp)).toBeNull();
    expect(ownPictureId(h.ctx, nam)).toBe("capture:abc");
    expect(ownPictureId(h.ctx, unknown)).toBe("picB");
    expect(lookPictures(h.ctx, amp)).toEqual(["/pic/a", "/assets/amp.png"]);
    expect(lookPictures(h.ctx, nam)).toEqual(["/pic/b", "https://pics.example/abc.png", "/assets/nam.png"]);
    const noGiven = harness({
      look: { presets: { "0:1": { name: "Clean", blocks: {} } } },
    });
    expect(lookPictures(noGiven.ctx, noGiven.server.state!.blocks[0]!)).toEqual(["/assets/amp.png"]);
  });

  it("classifies block kinds and lists the blocks of each kind", () => {
    const h = harness();
    const [amp, nam, delay] = h.server.state!.blocks as Block[];
    expect(kindFor(h.ctx, amp!)).toBe("amp");
    expect(kindFor(h.ctx, nam!)).toBe("amp");
    expect(kindFor(h.ctx, delay!)).toBe("delay");
    expect(kindKeyOf(h.ctx, amp!)).toBe("amp");
    expect(kindKeyOf(h.ctx, nam!)).toBe("amp");
    expect(kindKeyOf(h.ctx, { dsp: 0, id: "block9", model: "plain" })).toBe("plain");
    expect(lookKinds(h.ctx)).toEqual([
      ["amp", "Amp blocks"],
      ["delay", "Delay blocks"],
      ["default", "Everything else"],
    ]);
    expect(kindLabel(h.ctx, "amp")).toBe("Amp blocks");
    expect(kindLabel(h.ctx, "default")).toBe("Everything else");
    expect(kindLabel(h.ctx, "missing")).toBe("missing");
    expect(blocksOfKind(h.ctx, "amp").map((entry) => entry.id)).toEqual(["block1", "block2"]);
    expect(blocksOfKind(h.ctx, "delay").map((entry) => entry.id)).toEqual(["block3"]);
    expect(blocksOfKind(h.ctx, "default")).toEqual([]);
    expect(factoryOf(h.ctx, "default")).toBe("studio");
    expect(factoryOf(h.ctx, "amp")).toBe("stage");
    expect(factoryOf(h.ctx, "missing")).toBeUndefined();
    expect(factoryOf(harness({ look: null }).ctx, "default")).toBeUndefined();
  });

  it("reads the selected block and the look keys", () => {
    const h = harness();
    const [amp, nam] = h.server.state!.blocks as Block[];
    expect(lookBlock(h.ctx)).toBe(amp);
    expect(lookBlockKey(h.ctx, amp!)).toBe("amp");
    expect(lookBlockKey(h.ctx, nam!)).toBe("slot:3");
    expect(lookBlockKey(h.ctx, { ...nam!, slot: undefined })).toBe("nam");
    expect(lookBlockKey(h.ctx, null)).toBe("");
    const nonChain = harness({
      blocks: [{ dsp: 0, id: "inputA", model: "amp", input: 0, enabled: true }],
      selected: { dsp: 0, id: "inputA" },
    });
    expect(lookBlock(nonChain.ctx)).toBeNull();
    expect(lookBlock(harness({ selected: null }).ctx)).toBeNull();
    expect(presetKey(h.ctx)).toBe("0:1");
    expect(presetKey(harness({ setlistOf: () => null }).ctx)).toBeNull();
    const noPresetCtx = harness({ look: lookState });
    noPresetCtx.server.state!.preset = null;
    expect(presetKey(noPresetCtx.ctx)).toBeNull();
    expect(presetNumber(noPresetCtx.ctx)).toBe(0);
    expect(presetNumber(h.ctx)).toBe(1);
    expect(presetRef(h.ctx)).toEqual({ setlist: 0, number: 1 });
    const nonInteger = harness();
    nonInteger.server.state!.preset = { setlist: 0, number: 1.5, name: "Clean" };
    expect(presetKey(nonInteger.ctx)).toBeNull();
    expect(keptLook(h.ctx)).toBe((lookState.presets as Record<string, unknown>)["0:1"]);
    expect(keptLook(harness({ look: null }).ctx)).toBeNull();
    const nameChanged = harness({ look: { presets: { "0:1": { name: "Another", scene: "studio" } } } });
    expect(presetLook(nameChanged.ctx)).toBeNull();
    expect(presetLook(harness({ look: null }).ctx)).toBeNull();
  });
});

describe("Floor look grids", () => {
  it("builds a scene grid with the none cell and marks", () => {
    const h = harness();
    const grid = sceneGridData(h.ctx, "studio", "preset", {
      none: "By kind of block",
      category: "amp",
      key: "k",
      marked: "stage",
      mark: "Preset",
    });
    expect(grid).toMatchObject({
      type: "scenes",
      scope: "preset",
      category: "amp",
      key: "k",
      none: "By kind of block",
      now: "studio",
      marked: "stage",
      mark: "Preset",
    });
    const cells = grid.cells as Array<Record<string, unknown>>;
    expect(cells[0]).toEqual({
      name: null,
      label: "By kind of block",
      current: false,
      marked: false,
      mark: "",
      title: "",
      thumb: "",
    });
    const studio = cells.find((cell) => cell.name === "studio");
    expect(studio).toEqual({
      name: "studio",
      label: "Studio",
      current: true,
      marked: false,
      mark: "",
      title: "Studio",
      thumb: "studio-small",
    });
    const stage = cells.find((cell) => cell.name === "stage");
    expect(stage).toEqual({
      name: "stage",
      label: "Stage",
      current: false,
      marked: true,
      mark: "Preset",
      title: "Stage (preset)",
      thumb: "stage-1",
    });
    const def = sceneGridData(h.ctx, null, "default", {});
    expect(def).toMatchObject({ category: null, key: null, none: null, marked: null, mark: "Default" });
    expect((def.cells as Array<Record<string, unknown>>)[0]?.current).toBe(false);

    const actions: Array<Record<string, unknown>> = [];
    const amp = h.server.state!.blocks[0]!;
    const blockGrid = blockSceneGrid(h.ctx, amp, { name: "stage", from: "own" }, "studio", actions);
    expect(actions).toEqual([
      { label: "Use the preset’s", op: { kind: "scene", scope: "block", name: null, key: "amp" } },
    ]);
    expect(blockGrid).toMatchObject({ marked: "studio", mark: "Preset" });
    const actionsDefault: Array<Record<string, unknown>> = [];
    blockSceneGrid(h.ctx, amp, { name: "stage", from: "own" }, null, actionsDefault);
    expect(actionsDefault[0]).toEqual({
      label: "Use the default",
      op: { kind: "scene", scope: "block", name: null, key: "amp" },
    });
    const notOwn: Array<Record<string, unknown>> = [];
    const defaultGrid = blockSceneGrid(h.ctx, amp, { name: "studio", from: "preset" }, null, notOwn);
    expect(notOwn).toEqual([]);
    expect(defaultGrid).toMatchObject({ marked: "studio", mark: "Default" });
  });

  it("builds picture grids by group and search", () => {
    const h = harness();
    const amp = h.server.state!.blocks[0]!;
    const actions: Array<Record<string, unknown>> = [];
    const grid = blockPictureGrid(h.ctx, amp, h.ctx.deps.blockFacts.model(amp), "picA", "picA", actions);
    expect(actions).toEqual([{ label: "Use its own", op: { kind: "picture", id: null } }]);
    expect(grid).toMatchObject({ type: "pictures", query: "", empty: false });
    const cells = grid.cells as Array<Record<string, unknown>>;
    expect(cells.map((cell) => cell.id)).toEqual(["picA"]);
    expect(cells[0]).toEqual({ id: "picA", name: "Picture A", urls: ["/pic/a"], on: true });
    const nam = h.server.state!.blocks[1]!;
    const shownNam = blockPictureGrid(h.ctx, nam, h.ctx.deps.blockFacts.model(nam), "picB", null, []);
    expect((shownNam.cells as Array<Record<string, unknown>>).map((cell) => cell.id)).toEqual(["picB"]);
    const shownB = blockPictureGrid(h.ctx, amp, h.ctx.deps.blockFacts.model(amp), "picB", null, []);
    expect((shownB.cells as Array<Record<string, unknown>>).map((cell) => cell.id)).toEqual(["picA", "picB"]);
    const searching = harness();
    searching.ctx.state.find = " b ";
    const search = blockPictureGrid(searching.ctx, amp, searching.ctx.deps.blockFacts.model(amp), null, null, []);
    expect(search).toMatchObject({ query: " b ", empty: false });
    expect((search.cells as Array<Record<string, unknown>>).map((cell) => cell.id)).toEqual(["picB"]);
    searching.ctx.state.find = "zzz";
    const none = blockPictureGrid(searching.ctx, amp, searching.ctx.deps.blockFacts.model(amp), null, null, []);
    expect(none).toMatchObject({ empty: true, cells: [] });
  });

  it("pictures a kind from the first block, the current block or the catalog", () => {
    const h = harness();
    expect(kindPicture(h.ctx, "amp")).toEqual({
      urls: ["/pic/a", "/assets/amp.png"],
      name: "US Double Nrm",
    });
    expect(kindPicture(h.ctx, "delay")).toEqual({
      urls: ["/assets/delay.png"],
      name: "Simple Delay",
    });
    expect(kindPicture(h.ctx, "default")).toEqual({ urls: [], name: "Everything else" });
    const noSelection = harness({ selected: null });
    expect(kindPicture(noSelection.ctx, "amp").name).toBe("US Double Nrm");
    const catalogPicture = harness({
      look: { categories: [["missing", "Amp"]] },
      selected: null,
      blocks: [{ dsp: 0, id: "inputA", model: "amp", input: 0 }],
    });
    catalogPicture.ctx.state.kind = "missing";
    expect(kindPicture(catalogPicture.ctx, "missing")).toEqual({ urls: ["/pic/a"], name: "Amp" });
    const noPicture = harness({ selected: null, blocks: [] });
    expect(kindPicture(noPicture.ctx, "missing")).toEqual({ urls: [], name: "missing" });
  });
});

describe("Floor look kind models", () => {
  it("builds the defaults model and counts moved kinds", () => {
    const h = harness({ state: { scope: "defaults", kind: "amp", part: "scene" } });
    const say: Array<Record<string, unknown>> = [];
    const topActions: Array<Record<string, unknown>> = [];
    const result = defaultsModel(h.ctx, say, topActions);
    expect(result.moved).toBe(2);
    expect(say).toEqual([
      { b: "Every Amp blocks block" },
      { t: ", in every preset, unless a preset or a block has a look of its own. These are what the Floor shows." },
    ]);
    expect(topActions[0]).toMatchObject({
      label: "Keep in demo session",
      primary: true,
      op: { kind: "saveLook" },
    });
    expect(h.modeWord).toHaveBeenCalledWith("Save for the Floor", "Keep in demo session");
    const what = result.what as { type: string; items: Array<Record<string, unknown>> };
    expect(what.type).toBe("kinds");
    expect(what.items).toEqual([
      {
        key: "amp",
        label: "Amp blocks",
        on: true,
        changed: true,
        title: "Changed from Stage",
      },
      { key: "delay", label: "Delay blocks", on: false, changed: true, title: "Changed from Studio" },
      { key: "default", label: "Everything else", on: false, changed: false, title: "" },
    ]);
    expect(result.grid).toMatchObject({ category: "amp", marked: "stage", scope: "default" });
    const defaults = harness({ state: { scope: "defaults", kind: "default" } });
    const defaultSay: Array<Record<string, unknown>> = [];
    defaultsModel(defaults.ctx, defaultSay, []);
    expect(defaultSay[0]).toEqual({ b: "Every other kind of block" });
    const unchanged = harness({
      look: {
        categories: [["amp", "Amp blocks"]],
        assign: { default: "studio", category: { amp: "studio" } },
        factory: { default: "studio", category: { amp: "studio" } },
      },
      state: { scope: "defaults", kind: "amp" },
    });
    const unchangedActions: Array<Record<string, unknown>> = [];
    expect(defaultsModel(unchanged.ctx, [], unchangedActions).moved).toBe(0);
    expect(unchangedActions).toHaveLength(1);
  });

  it("builds the preset model and offers to adopt a kept look", () => {
    const h = harness({ state: { scope: "preset" } });
    const say: Array<Record<string, unknown>> = [];
    const actions: Array<Record<string, unknown>> = [];
    const result = presetModel(h.ctx, say, actions);
    expect(say).toEqual([{ b: "001 Clean" }, { t: ". Every block in this preset that has no look of its own." }]);
    expect(actions).toEqual([{ label: "Put this preset back on the defaults", op: { kind: "clearPreset" } }]);
    expect(result).toMatchObject({
      adoptName: "",
      what: {
        type: "preset",
        whole: true,
        background: "studio-small",
        label: "Studio",
      },
      grid: { scope: "preset", none: "By kind of block", now: "studio" },
    });
    const keptOnly = harness({
      look: { presets: { "0:1": { name: "Another", scene: "studio" } } },
      state: { scope: "preset" },
    });
    const keptActions: Array<Record<string, unknown>> = [];
    const kept = presetModel(keptOnly.ctx, [], keptActions);
    expect(kept.adoptName).toBe("Another");
    expect(kept.what).toMatchObject({ whole: false, background: "", label: "By kind of block" });
    expect(keptActions).toEqual([]);
    const byKind = harness({ look: null, state: { scope: "preset" } });
    expect(presetModel(byKind.ctx, [], []).what).toMatchObject({ whole: false });
  });

  it("builds a block's scene and picture parts", () => {
    const h = harness();
    const amp = h.server.state!.blocks[0]!;
    const sceneSay: Array<Record<string, unknown>> = [];
    const sceneActions: Array<Record<string, unknown>> = [];
    const scene = blockModel(h.ctx, amp, sceneSay, sceneActions, "studio");
    expect(sceneSay).toEqual([
      { b: "US Double Nrm" },
      { t: " in 001 Clean. Only this block, only in this preset. Everything else keeps its look." },
    ]);
    expect(scene.what).toEqual({
      type: "parts",
      items: [
        {
          id: "scene",
          words: "Background",
          now: "Stage",
          changed: true,
          background: "stage-1",
        },
        {
          id: "picture",
          words: "Picture",
          now: "Picture A",
          changed: true,
          urls: ["/pic/a", "/assets/amp.png"],
        },
      ],
    });
    expect(scene.grid).toMatchObject({ type: "scenes", scope: "block", marked: "studio" });
    expect(sceneActions[0]).toEqual({
      label: "Use the preset’s",
      op: { kind: "scene", scope: "block", name: null, key: "amp" },
    });
    const nam = h.server.state!.blocks[1]!;
    const pictureState = harness({ state: { part: "pictures" } });
    const picture = blockModel(pictureState.ctx, nam, [], [], null);
    expect(picture.what).toEqual({
      type: "parts",
      items: [
        { id: "scene", words: "Background", now: "Studio", changed: false, background: "studio-small" },
        {
          id: "picture",
          words: "Picture",
          now: "Picture B",
          changed: true,
          urls: ["/pic/b", "https://pics.example/abc.png", "/assets/nam.png"],
        },
      ],
    });
    expect(picture.grid).toMatchObject({ type: "pictures" });
    const noLook = harness({ look: null });
    const plain = noLook.server.state!.blocks[0]!;
    const noLookModel = blockModel(noLook.ctx, plain, [], [], null);
    expect((noLookModel.what as { items: Array<Record<string, unknown>> }).items[0]).toMatchObject({
      now: "",
      changed: false,
      background: "",
    });
  });
});

describe("Floor look model", () => {
  it("builds the defaults scope, including the reset action when kinds moved", () => {
    const h = harness({ state: { scope: "defaults", kind: "amp" } });
    const model = buildLookModel(h.ctx);
    expect(model).toMatchObject({
      scope: "defaults",
      part: "scene",
      adoptName: "",
      scopes: ["block", "preset", "defaults", "packs"],
      packsDot: "",
      foot: {
        text: "Save for the Floor sends these to the Floor. Normal live editing pauses while it runs; Art packs says what it has.",
        action: { label: "Put every default back", op: { kind: "resetDefaults" } },
      },
    });
    expect(model.floor).toBeNull();
    expect(model.what).toMatchObject({ type: "kinds" });
    const unchanged = harness({
      state: { scope: "defaults", kind: "amp" },
      look: {
        categories: [["amp", "Amp blocks"]],
        assign: { default: "studio", category: { amp: "studio" } },
        factory: { default: "studio", category: { amp: "studio" } },
      },
    });
    expect((buildLookModel(unchanged.ctx).foot as Record<string, unknown>).action).toBeUndefined();
  });

  it("says when the preset is unknown and when no block is picked", () => {
    const noKey = harness({ setlistOf: () => null });
    const unknown = buildLookModel(noKey.ctx);
    expect(unknown.say).toEqual([{ t: "HX Edit has not said which preset this is yet." }]);
    expect(unknown.what).toBeNull();
    expect(unknown.grid).toBeNull();
    expect(unknown.stage).toMatchObject({ pictureUrls: ["/assets/amp.png"], title: "US Double Nrm" });
    const empty = harness({ selected: null });
    const none = buildLookModel(empty.ctx);
    expect(none.say).toEqual([{ t: "Click a block in the chain to change its look." }]);
    expect(none.what).toBeNull();
    expect(none.stage).toMatchObject({ pictureUrls: [], title: "No block picked" });
  });

  it("builds the preset scope with its foot text", () => {
    const h = harness({ state: { scope: "preset" } });
    const model = buildLookModel(h.ctx);
    expect(model.say).toEqual([{ b: "001 Clean" }, { t: ". Every block in this preset that has no look of its own." }]);
    expect(model.foot).toEqual({
      text: "Focus Mode shows this at once. The Floor takes this preset’s background when HX Edit closes.",
    });
    expect(model.adoptName).toBe("");
    expect(model.stage).toMatchObject({ background: 'url("stage-1")' });
  });

  it("builds the block scope with its stage, captures and packs dot", () => {
    const h = harness({
      floor: { ready: true },
      captures: Array.from({ length: 11 }, (_, index) => ({
        slot: index + 1,
        name: "Capture " + (index + 1),
        icon: index % 2 === 0 ? "icon" + index : undefined,
      })),
    });
    const model = buildLookModel(h.ctx);
    expect(model.foot).toEqual({
      text: "Focus Mode shows this at once. The Floor can’t show one block’s own look yet: it shows the preset’s or the default.",
    });
    expect(model.scopes).toEqual(["block", "preset", "defaults", "packs"]);
    expect(model.floor).toEqual({ ready: true });
    expect(model.packsDot).toBe("dot");
    expect(model.stage).toEqual({
      background: 'url("stage-1")',
      pictureUrls: ["/pic/a", "/assets/amp.png"],
      title: "US Double Nrm",
      sub: "Amp blocks",
    });
    const captures = model.capturePictures as { count: number; items: Array<Record<string, unknown>> };
    expect(captures.count).toBe(6);
    expect(captures.items).toHaveLength(6);
    expect(captures.items[0]).toEqual({
      slot: 1,
      name: "Capture 1",
      urls: ["https://pics.example/icon0.png"],
    });
  });

  it("builds the defaults picture when the picked block does not match the kind", () => {
    const h = harness({ state: { scope: "defaults", kind: "delay" } });
    const model = buildLookModel(h.ctx);
    expect(model.stage).toEqual({
      background: 'url("stage-1")',
      pictureUrls: ["/assets/delay.png"],
      title: "Simple Delay",
      sub: "Stage",
    });
    const noLook = harness({ look: null, state: { scope: "defaults", kind: "missing" } });
    expect(buildLookModel(noLook.ctx).stage).toMatchObject({ pictureUrls: [], title: "missing", sub: "" });
  });
});

describe("Floor look follow, key and operations", () => {
  it("follows the selected block only when it changes", () => {
    const h = harness({ state: { followed: "", part: "pictures", find: "x", kind: "delay" } });
    followLookBlock(h.ctx);
    expect(h.state).toMatchObject({
      followed: "0:block1:amp",
      part: "scene",
      find: "",
      kind: "amp",
    });
    h.state.kind = "delay";
    followLookBlock(h.ctx);
    expect(h.state.kind).toBe("delay");
    const noLook = harness({ look: null, state: { followed: "x", part: "pictures", find: "q", kind: "delay" } });
    followLookBlock(noLook.ctx);
    expect(noLook.state).toMatchObject({ followed: "0:block1:amp", part: "scene", find: "", kind: "delay" });
    const noBlock = harness({ selected: null, state: { followed: "x", part: "pictures", find: "q", kind: "delay" } });
    followLookBlock(noBlock.ctx);
    expect(noBlock.state).toMatchObject({ followed: "", part: "scene", find: "", kind: "delay" });
    const end = harness({
      blocks: [{ dsp: 0, id: "inputA", model: "amp", input: 0 }],
      selected: { dsp: 0, id: "inputA" },
      state: { followed: "", kind: "delay" },
    });
    followLookBlock(end.ctx);
    expect(end.state).toMatchObject({ followed: "0:inputA:amp", kind: "delay" });
  });

  it("publishes a key that follows the look, preset, blocks and captures", () => {
    const h = harness();
    expect(lookPublishKey(h.ctx, true, false)).toEqual(expect.any(String));
    const key = lookPublishKey(h.ctx, true, false);
    expect(lookPublishKey(h.ctx, true, false)).toBe(key);
    expect(lookPublishKey(h.ctx, false, true)).not.toBe(key);
    h.state.part = "pictures";
    expect(lookPublishKey(h.ctx, true, false)).not.toBe(key);
    const empty = harness();
    (empty.ctx.deps.server as ServerSnapshot).state = null;
    expect(lookPublishKey(empty.ctx, true, false)).toBe("");
    const noCaptures = harness();
    const noCapturesState = noCaptures.ctx.deps.server.state as unknown as Record<string, unknown>;
    delete noCapturesState.captures;
    expect(lookPublishKey(noCaptures.ctx, true, false)).toEqual(expect.any(String));
  });

  it("sends scene operations for each scope", () => {
    const h = harness();
    runLookOp(h.ctx, null);
    expect(h.ask).not.toHaveBeenCalled();
    runLookOp(h.ctx, { kind: "scene", scope: "block", name: "stage" });
    expect(h.ask).toHaveBeenLastCalledWith("look", {
      scope: "block",
      preset: { setlist: 0, number: 1 },
      key: "amp",
      scene: "stage",
    });
    runLookOp(h.ctx, { kind: "scene", scope: "preset", name: "studio" });
    expect(h.ask).toHaveBeenLastCalledWith("look", {
      scope: "preset",
      preset: { setlist: 0, number: 1 },
      scene: "studio",
    });
    runLookOp(h.ctx, { kind: "scene", scope: "default", name: "stage" });
    expect(h.ask).toHaveBeenLastCalledWith("look", { scope: "default", category: "amp", scene: "stage" });
    runLookOp(h.ctx, { kind: "scene", scope: "default", category: "delay", name: "studio" });
    expect(h.ask).toHaveBeenLastCalledWith("look", { scope: "default", category: "delay", scene: "studio" });
    const before = h.ask.mock.calls.length;
    runLookOp(h.ctx, { kind: "scene", scope: "other", name: "x" });
    expect(h.ask.mock.calls.length).toBe(before);
  });

  it("sends block picture operations and skips when no chain block is picked", () => {
    const h = harness();
    runLookOp(h.ctx, { kind: "picture", id: "picB" });
    expect(h.ask).toHaveBeenLastCalledWith("look", {
      scope: "block",
      preset: { setlist: 0, number: 1 },
      key: "amp",
      picture: "picB",
    });
    runLookOp(h.ctx, { kind: "picture", id: null });
    expect(h.ask).toHaveBeenLastCalledWith("look", {
      scope: "block",
      preset: { setlist: 0, number: 1 },
      key: "amp",
      picture: null,
    });
    const nam = harness({ selected: { dsp: 0, id: "block2" } });
    runLookOp(nam.ctx, { kind: "picture", id: "capture:abc" });
    expect(nam.ask).toHaveBeenLastCalledWith("look", {
      scope: "block",
      preset: { setlist: 0, number: 1 },
      key: "slot:3",
      picture: null,
    });
    const none = harness({ selected: null });
    runLookOp(none.ctx, { kind: "picture", id: "picB" });
    expect(none.ask).not.toHaveBeenCalled();
  });

  it("sends the preset and look-save operations", () => {
    const h = harness();
    const ops: Array<FloorLookOp> = [
      { kind: "adoptPreset" },
      { kind: "clearPreset" },
      { kind: "resetDefaults" },
      { kind: "saveLook" },
      { kind: "unknown" },
    ];
    for (const op of ops) runLookOp(h.ctx, op);
    expect(h.ask.mock.calls).toEqual([
      ["look", { scope: "preset", preset: { setlist: 0, number: 1 }, adopt: true }],
      ["look", { scope: "preset", preset: { setlist: 0, number: 1 }, clear: true }],
      ["look", { scope: "default", reset: true }],
      ["lookSave", { discard: true }],
    ]);
  });
});
