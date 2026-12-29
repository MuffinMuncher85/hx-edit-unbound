import { afterEach, describe, expect, it, vi } from "vitest";

import { buildChainModel, chainSplitFormat } from "../../src/renderer/workbench/services/ChainViewModel";
import {
  ChainService,
  type ChainServiceDeps,
  type ChainStage,
} from "../../src/renderer/workbench/services/ChainService";
import type { ChainPath } from "../../src/domain/workbench/chain/chain";
import type { Block } from "../../src/shared/types/preset";
import { ampBlock, delayBlock, namBlock, viewFacts } from "./fixtures/workbenchView";

const blocks = [ampBlock, namBlock, delayBlock];

function harness(layout = "workbench") {
  const { facts, server } = viewFacts({
    blocks,
    selected: { dsp: 0, id: "block1" },
    captures: [{ slot: 3, name: "My Cap", icon: "abc", gear: "amp" }],
    irs: [{ slot: 5, name: "My IR" }],
    topology: ["SABJ", "AB"],
  });
  const dispatch = vi.fn();
  const ask = vi.fn();
  const stagePictures = vi.fn(() => ["/stage.png"]);
  const stageGear = vi.fn(() => ["gear", "big"]);
  const sceneName = vi.fn(() => "StageScene");
  const pinned = vi.fn(() => true);
  const stageKey = vi.fn(() => "stage-key");
  const previewNow = vi.fn((): unknown => null);
  const previewKey = vi.fn(() => "preview-key");
  const blockView = vi.fn((): Record<string, unknown> | null => null);
  let currentLayout = layout;
  let picking: { empty?: boolean; adding?: boolean; dsp?: number; lane?: number; place?: number } | null = null;
  let measure: number | null = 800;
  const deps: ChainServiceDeps = {
    server,
    dispatch,
    ask,
    blockFacts: facts,
    tone3000: { previewNow, previewKey } as unknown as ChainServiceDeps["tone3000"],
    getLayout: () => currentLayout,
    getPicking: () => picking,
    getBlockView: blockView,
    getShown: (param, value) => (param as { id?: string } | undefined)?.id + "=" + String(value),
    measureBoard: () => measure,
    stage: {
      sizes: () => ({ YA: 1, YB: 2, TILE_H: 3, TILE_TOP: 4, TILE_W: 5, TAG: 6 }),
      pictures: stagePictures,
      gearClass: stageGear,
      sceneName: () => sceneName(),
      pinned: () => pinned(),
      key: () => stageKey(),
    } satisfies ChainStage,
  };
  return {
    deps,
    server,
    facts,
    dispatch,
    ask,
    stagePictures,
    stageGear,
    sceneName,
    pinned,
    stageKey,
    previewNow,
    previewKey,
    blockView,
    setLayout: (value: string) => {
      currentLayout = value;
    },
    setPicking: (value: typeof picking) => {
      picking = value;
    },
    setMeasure: (value: number | null) => {
      measure = value;
    },
  };
}

const splitBlock: Block = {
  dsp: 0,
  id: "split",
  model: "HD2_AppDSPFlowSplitY",
  enabled: true,
  values: { BalanceA: 0.2, BalanceB: 0.8 },
};
const joinBlock: Block = { dsp: 0, id: "join", enabled: true, values: { "A Level": -1.5, "B Level": 2 } };

function path(overrides: Partial<ChainPath> = {}): ChainPath {
  return {
    dsp: 0,
    input: { block: { dsp: 0, id: "inputA", model: "amp" }, name: "Guitar" },
    output: { block: { dsp: 0, id: "outputA", model: "amp" }, name: "Left" },
    a: [ampBlock, null, null, null, null, null, null, null],
    b: [null, delayBlock, null, null, null, null, null, null],
    from: 0,
    to: 8,
    split: splitBlock,
    join: joinBlock,
    inputB: { block: { dsp: 0, id: "inputB", model: "amp" }, name: "Path 1" },
    outputB: { block: { dsp: 0, id: "outputB", model: "amp" }, name: "Right" },
    empty: false,
    ...overrides,
  };
}

describe("chain view model", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("formats split parameters through the catalog's control format", () => {
    const h = harness();
    const format = chainSplitFormat(h.deps, splitBlock);
    expect(format("BalanceA", 0.2)).toBe("BalanceA=0.2");
    expect(format("BalanceB", 0.8)).toBe("BalanceB=0.8");
    expect(format("Missing", 1)).toBe("1");
    const noParams = chainSplitFormat(h.deps, { dsp: 0, id: "split", model: "plain" });
    expect(noParams("x", 2)).toBe("2");
  });

  it("builds a workbench board with tiles, endpoints, split notes and previews", () => {
    const h = harness();
    const sizes = { YA: 52, YB: 166, TILE_H: 104, TILE_TOP: 52, TILE_W: 105, TAG: 88 };
    const model = buildChainModel({
      deps: h.deps,
      sizes,
      paths: [path()],
      width: 800,
      now: ampBlock,
    });
    expect(model).toMatchObject({
      layout: "workbench",
      width: 800,
      sizes,
      nowKey: "0|block1",
      preview: null,
      stage: null,
      dsp: [
        { share: 13, level: "ok" },
        { share: 93, level: "" },
      ],
      pickingPlace: null,
    });
    const paths = model.paths as Array<Record<string, unknown>>;
    expect(paths[0]).toMatchObject({
      dsp: 0,
      from: 0,
      to: 8,
      input: { name: "Guitar", view: { pictures: ["/assets/amp.png"], gear: null } },
      output: { name: "Left" },
      inputB: { name: "Path 1" },
      outputB: { name: "Right" },
    });
    const a = paths[0]?.a as Array<Record<string, unknown> | null>;
    expect(a[0]).toMatchObject({ pictures: ["/assets/amp.png"], gear: null });
    const b = paths[0]?.b as Array<Record<string, unknown> | null>;
    expect(b[1]).toMatchObject({ pictures: ["/assets/delay.png"], gear: null });
    expect(paths[0]?.split).toMatchObject({
      note: "A BalanceA=0.2, B BalanceB=0.8",
      gaps: [0, 1],
    });
    expect(paths[0]?.join).toMatchObject({
      note: "A −1.5 dB, B 2.0 dB",
      gaps: [2, 3, 4, 5, 6, 7, 8],
    });
  });

  it("uses the stage tiles, scene and preview facts", () => {
    const h = harness("stage");
    h.previewNow.mockReturnValue({
      tone: { id: 4 },
      block: ampBlock,
      kept: 1,
      trial: 2,
      free: true,
    });
    h.setPicking({ empty: true, dsp: 0, lane: 1, place: 3 });
    h.blockView.mockReturnValue({ custom: true });
    const model = buildChainModel({
      deps: h.deps,
      sizes: { YA: 1, YB: 2, TILE_H: 3, TILE_TOP: 4, TILE_W: 5, TAG: 6 },
      paths: [path()],
      width: 900,
      now: null,
    });
    expect(model).toMatchObject({
      layout: "stage",
      nowKey: null,
      pickingPlace: { dsp: 0, lane: 1, place: 3 },
      stage: { name: "StageScene", pinned: true },
      preview: {
        tone: { id: 4 },
        blockKey: "0|block1",
        kept: 1,
        trial: 2,
        free: true,
        blockName: "US Double Nrm",
        blockDsp: 0,
      },
    });
    const a = (model.paths as Array<Record<string, unknown>>)[0]?.a as Array<Record<string, unknown>>;
    expect(a[0]).toMatchObject({ custom: true, pictures: ["/stage.png"], gear: ["gear", "big"] });
    expect(h.stagePictures).toHaveBeenCalledWith(ampBlock);
    expect(h.stageGear).toHaveBeenCalledWith(ampBlock);
    h.setLayout("workbench");
    h.setPicking({ empty: false, dsp: 0, lane: 0, place: 0 });
    const noEmpty = buildChainModel({
      deps: h.deps,
      sizes: { YA: 0, YB: 0, TILE_H: 0, TILE_TOP: 0, TILE_W: 0, TAG: 0 },
      paths: [],
      width: 1,
      now: null,
    });
    expect(noEmpty.pickingPlace).toBeNull();
    expect(noEmpty.stage).toBeNull();
    expect((noEmpty.paths as unknown[]).length).toBe(0);
  });

  it("copes with missing DSP views and a preview without a block", () => {
    const h = harness();
    h.server.dsp = null;
    h.previewNow.mockReturnValue({ tone: 1, block: null, kept: 0, trial: 0, free: false });
    const model = buildChainModel({
      deps: h.deps,
      sizes: { YA: 0, YB: 0, TILE_H: 0, TILE_TOP: 0, TILE_W: 0, TAG: 0 },
      paths: [path({ b: null, split: null, join: null, inputB: null, outputB: null })],
      width: 1,
      now: null,
    });
    expect(model.dsp).toEqual([null, null]);
    expect(model.preview).toEqual({
      tone: 1,
      blockKey: null,
      kept: 0,
      trial: 0,
      free: false,
      blockName: "",
      blockDsp: null,
    });
    const p = (model.paths as Array<Record<string, unknown>>)[0];
    expect(p).toMatchObject({ b: null, split: null, join: null, inputB: null, outputB: null });
    h.server.dsp = { 0: { used: 10, budget: 0 }, 1: { used: "x", budget: 75, level: "bad" } };
    const odd = buildChainModel({
      deps: h.deps,
      sizes: { YA: 0, YB: 0, TILE_H: 0, TILE_TOP: 0, TILE_W: 0, TAG: 0 },
      paths: [],
      width: 1,
      now: null,
    });
    expect(odd.dsp).toEqual([null, null]);
  });
});

describe("chain service", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("publishes a cached board and invalidates it", () => {
    vi.useFakeTimers();
    const h = harness();
    const service = new ChainService(h.deps);
    service.publish();
    expect(h.dispatch).toHaveBeenCalledTimes(1);
    const action = h.dispatch.mock.calls[0]?.[0] as { type: string; patch: { board: Record<string, unknown> } };
    expect(action.type).toBe("ui");
    expect(action.patch.board).toMatchObject({ layout: "workbench", width: 800 });
    service.publish();
    expect(h.dispatch).toHaveBeenCalledTimes(1);
    service.publish(true);
    expect(h.dispatch).toHaveBeenCalledTimes(2);
    service.invalidate();
    service.publish();
    expect(h.dispatch).toHaveBeenCalledTimes(3);
    expect(service.tileTop).toBe(52);
  });

  it("leaves the board alone without catalog, state or a measured width", () => {
    const h = harness();
    const service = new ChainService(h.deps);
    h.server.catalog = null;
    service.publish();
    expect(h.dispatch).not.toHaveBeenCalled();
    h.server.catalog = viewFacts().server.catalog;
    h.server.state = null;
    service.publish();
    expect(h.dispatch).not.toHaveBeenCalled();
    h.server.state = viewFacts().server.state;
    h.setMeasure(null);
    service.publish();
    expect(h.dispatch).not.toHaveBeenCalled();
  });

  it("uses stage sizes, keys and the adding-picker target", () => {
    vi.useFakeTimers();
    const h = harness("stage");
    const service = new ChainService(h.deps);
    h.setPicking({ adding: true, dsp: 0, lane: 0, place: 0 });
    service.publish();
    expect(service.tileTop).toBe(4);
    const first = h.dispatch.mock.calls[0]?.[0] as { patch: { board: Record<string, unknown> } };
    expect(first.patch.board).toMatchObject({ stage: { name: "StageScene", pinned: true } });
    expect(h.stageKey).toHaveBeenCalled();
    h.setPicking({ adding: true, dsp: 1, lane: 1, place: 5 });
    service.publish();
    expect(h.dispatch).toHaveBeenCalledTimes(2);
    h.previewKey.mockReturnValue("other");
    service.publish();
    expect(h.dispatch).toHaveBeenCalledTimes(3);
    h.setMeasure(1200);
    service.publish();
    expect(h.dispatch).toHaveBeenCalledTimes(4);
    service.publish();
    expect(h.dispatch).toHaveBeenCalledTimes(4);
  });

  it("publishes once when a change or picker state arrives", () => {
    vi.useFakeTimers();
    const h = harness();
    const service = new ChainService(h.deps);
    h.setPicking({ adding: true, dsp: 1, lane: 1, place: 6 });
    service.publish();
    const action = h.dispatch.mock.calls[0]?.[0] as { patch: { board: { nowKey: string } } };
    expect(action.patch.board.nowKey).toBe("1|pending");
    h.setPicking({ adding: true, dsp: 0, lane: 0, place: 0 });
    h.blockView.mockReturnValue({ custom: true });
    service.publish();
    const second = h.dispatch.mock.calls[1]?.[0] as { patch: { board: { nowKey: string } } };
    expect(second.patch.board.nowKey).toBe("0|block1");
  });

  it("shows pending blocks until the reading settles and runs the pending timer", () => {
    vi.useFakeTimers();
    const local = harness();
    const service = new ChainService(local.deps);
    service.ask("add", { dsp: 0, id: "", place: 2, lane: 0, symbol: "amp" });
    expect(local.ask).toHaveBeenCalledWith("add", { dsp: 0, id: "", place: 2, lane: 0, symbol: "amp" });
    expect(service.addFollow).toMatchObject({ dsp: 0, place: 2, lane: 0, symbol: "amp" });
    expect(service.shownBlocks().map((block) => block.id)).toEqual(["block1", "block2", "block4", "pending"]);
    local.server.state!.blocks.push({
      dsp: 0,
      id: "block5",
      model: "amp",
      position: 2,
      path: 0,
      enabled: true,
    });
    expect(service.shownBlocks().map((block) => block.id)).toEqual(["block1", "block2", "block4", "block5"]);
    service.ask("remove", { dsp: 0, id: "block1", place: 0, lane: 0 });
    expect(service.addFollow).toBeNull();
    expect(service.shownBlocks().map((block) => block.id)).toEqual(["block2", "block4", "block5"]);
    const dispatchBefore = local.dispatch.mock.calls.length;
    vi.advanceTimersByTime(3050);
    expect(local.dispatch.mock.calls.length).toBeGreaterThan(dispatchBefore);
    expect(service.shownBlocks().map((block) => block.id)).toEqual(["block1", "block2", "block4", "block5"]);
  });

  it("keeps a pending move for six seconds when it goes to lane B", () => {
    vi.useFakeTimers();
    const h = harness();
    const service = new ChainService(h.deps);
    service.ask("move", { dsp: 0, id: "block1", place: 0, lane: 1, to: 1 });
    expect(service.shownBlocks().some((block) => block.id === "pending")).toBe(true);
    vi.advanceTimersByTime(5999);
    expect(service.shownBlocks().some((block) => block.id === "pending")).toBe(true);
    vi.advanceTimersByTime(1050);
    expect(service.shownBlocks().map((block) => block.id)).toEqual(["block1", "block2", "block4"]);
  });

  it("checks DSP headroom for every kind of reading", () => {
    const h = harness();
    const service = new ChainService(h.deps);
    expect(service.fitsOn(ampBlock, 0)).toBe(true);
    expect(service.fitsOn(ampBlock, 1)).toBe(false);
    h.server.dsp = null;
    expect(service.fitsOn(ampBlock, 1)).toBe(true);
    h.server.dsp = { 1: { used: 70, budget: 90 } };
    expect(service.fitsOn(ampBlock, 1)).toBe(true);
    h.server.dsp = { 1: { used: "x", budget: 10 } };
    expect(service.fitsOn(ampBlock, 1)).toBe(true);
    h.server.dsp = { 1: { used: 70 } };
    expect(service.fitsOn(ampBlock, 1)).toBe(false);
    h.server.dsp = { 1: { used: 60, budget: 75 } };
    expect(service.fitsOn(ampBlock, 1)).toBe(false);
  });

  it("exposes the split formatter", () => {
    const h = harness();
    const service = new ChainService(h.deps);
    expect(service.splitFormat(splitBlock)("BalanceA", 0.2)).toBe("BalanceA=0.2");
  });
});
