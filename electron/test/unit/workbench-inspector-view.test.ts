import { describe, expect, it } from "vitest";

import { buildBlockView, routeChoice } from "../../src/renderer/workbench/services/InspectorBlockViews";
import { buildChoiceFacts } from "../../src/renderer/workbench/services/InspectorChoiceFacts";
import {
  buildLinedItem,
  buildCategoryOf,
  buildRoom,
  choiceKey,
  endpointChoices,
  endpointNow,
  folderStereo,
  isLinedItem,
  itemVersion,
} from "../../src/renderer/workbench/services/InspectorLookups";
import {
  buildEndpointModel,
  buildInspectorModel,
  choosePickChoices,
  placeTargetOf,
  setPickHome,
} from "../../src/renderer/workbench/services/InspectorModels";
import {
  buildPickItems,
  type PickItemsSource,
  type PickItemsState,
} from "../../src/renderer/workbench/services/InspectorPickItems";
import {
  buildPickerModel,
  type PickChoices,
  type PickerViewState,
} from "../../src/renderer/workbench/services/InspectorPickerModels";
import type {
  CatalogWithLists,
  InspectorPickItem,
  InspectorViewContext,
  Lined,
} from "../../src/renderer/workbench/services/InspectorTypes";
import type { InspectorViewContext as Context } from "../../src/renderer/workbench/services/InspectorTypes";
import type { Block } from "../../src/shared/types/preset";
import { ampBlock, delayBlock, irBlock, namBlock, viewFacts } from "./fixtures/workbenchView";

const capture = { slot: 3, name: "My Cap", icon: "abc", gear: "amp", id: "a".repeat(64) };
const inputBlock: Block = { dsp: 0, id: "inputA", model: "amp", enabled: true, input: 1 };
const outputBlock: Block = { dsp: 1, id: "outputA", model: "amp", enabled: true, output: 3 };
const splitBlock: Block = { dsp: 0, id: "split", model: "HD2_AppDSPFlowSplitY", enabled: true, values: {} };
const placeBlock: Block = { dsp: 0, id: "", model: "", enabled: true, isPlace: true, lane: 1, place: 2 };

function harness(overrides: Parameters<typeof viewFacts>[0] = {}) {
  const { facts, server } = viewFacts({
    blocks: [ampBlock, namBlock, delayBlock],
    selected: { dsp: 0, id: "block1" },
    captures: [capture],
    topology: ["SABJ", "AB"],
    ...overrides,
  });
  const ctx = { server, blockFacts: facts, getLayout: () => "workbench" } as Context;
  return { ctx, facts, server };
}

const space = { left: 50, budget: 75 };

function pickSource(overrides: Partial<PickItemsSource> = {}): PickItemsSource {
  const { ctx } = harness();
  const catalog = ctx.server.catalog as unknown as CatalogWithLists;
  return {
    lists: catalog.lists || [],
    captures: [capture, { slot: 4, name: "Pedal", icon: "", gear: "pedal" }],
    mine: [capture, { slot: 4, name: "Pedal", icon: "", gear: "pedal" }],
    folders: [
      { name: "Mono", models: ["amp", "plain"] },
      { name: "Stereo", models: ["amp", "delay"] },
      { name: "Other", models: ["delay"] },
    ],
    ...overrides,
  };
}

describe("inspector lookups", () => {
  it("classifies folders, endpoints and item versions", () => {
    expect(folderStereo("Stereo")).toBe(true);
    expect(folderStereo("Mono")).toBe(false);
    expect(folderStereo("Other")).toBeNull();
    expect(endpointNow(inputBlock)).toBe(1);
    expect(endpointNow(outputBlock)).toBe(3);
    expect(endpointNow({ ...inputBlock, input: undefined })).toBeUndefined();
    const catalog: CatalogWithLists = {
      inputs: ["Guitar", "Mic (gate)"],
      outputs: ["Out1", "Out2", "Out3", "Out4", "Out5"],
    };
    expect(endpointChoices(catalog, inputBlock)).toEqual([
      { route: 0, name: "Guitar", full: "Guitar" },
      { route: 1, name: "Mic", full: "Mic (gate)" },
    ]);
    expect(endpointChoices(catalog, { ...outputBlock, dsp: 0 }).map((choice) => choice.route)).toEqual([0, 1, 2, 3, 4]);
    expect(endpointChoices(catalog, outputBlock).map((choice) => choice.route)).toEqual([0, 1]);
    expect(endpointChoices({}, inputBlock)).toEqual([]);
    const { facts } = harness();
    expect(itemVersion(facts, { symbol: "amp" })).toBeNull();
    expect(itemVersion(facts, { symbol: "amp", stereo: true })).toBe(true);
    expect(itemVersion(facts, { symbol: "amp", stereo: false })).toBe(false);
    expect(itemVersion(facts, { symbol: "delay", stereo: true })).toBeNull();
    expect(itemVersion(facts, { capture })).toBeNull();
  });

  it("keys items and matches the lined marker", () => {
    const { ctx, facts } = harness();
    const block = ampBlock;
    expect(choiceKey({ symbol: "amp" }, facts)).toBe("m:amp");
    expect(choiceKey({ symbol: "amp", stereo: true }, facts)).toBe("m:amp:stereo");
    expect(choiceKey({ symbol: "amp", stereo: false }, facts)).toBe("m:amp:mono");
    expect(choiceKey({ capture }, facts)).toBe("c:3");
    expect(choiceKey({}, facts)).toBe("c:undefined");
    const lined: Lined = { dsp: 0, id: "block1", symbol: "amp" };
    expect(isLinedItem(null, block, { symbol: "amp" }, facts)).toBe(false);
    expect(isLinedItem(lined, delayBlock, { symbol: "amp" }, facts)).toBe(false);
    expect(isLinedItem(lined, block, { symbol: "amp" }, facts)).toBe(true);
    expect(isLinedItem(lined, block, { symbol: "amp", stereo: true }, facts)).toBe(false);
    expect(isLinedItem(lined, block, { symbol: "delay" }, facts)).toBe(false);
    expect(isLinedItem({ ...lined, stereo: true }, block, { symbol: "amp", stereo: true }, facts)).toBe(true);
    expect(isLinedItem({ dsp: 0, id: "block1", slot: 3 }, block, { capture }, facts)).toBe(true);
    expect(isLinedItem({ dsp: 0, id: "block1", slot: 4 }, block, { capture }, facts)).toBe(false);
    expect(isLinedItem({ dsp: 0, id: "block1" }, block, {}, facts)).toBe(false);
  });

  it("builds a lined item from the catalog or captures", () => {
    const { ctx } = harness();
    const catalog = ctx.server.catalog as unknown as CatalogWithLists;
    expect(buildLinedItem(null, ctx.server.state, catalog)).toBeNull();
    expect(buildLinedItem({ dsp: 0, id: "block1", symbol: "amp" }, ctx.server.state, catalog)).toEqual({
      symbol: "amp",
    });
    expect(buildLinedItem({ dsp: 0, id: "block1", symbol: "amp", stereo: true }, ctx.server.state, catalog)).toEqual({
      symbol: "amp",
      stereo: true,
    });
    expect(buildLinedItem({ dsp: 0, id: "block1", symbol: "amp", stereo: null }, ctx.server.state, catalog)).toEqual({
      symbol: "amp",
    });
    expect(buildLinedItem({ dsp: 0, id: "block1", symbol: "missing" }, ctx.server.state, catalog)).toBeNull();
    expect(buildLinedItem({ dsp: 0, id: "block1", slot: 3 }, ctx.server.state, catalog)).toEqual({ capture });
    expect(buildLinedItem({ dsp: 0, id: "block1", slot: 9 }, ctx.server.state, catalog)).toBeNull();
    expect(buildLinedItem({ dsp: 0, id: "block1", slot: 3 }, null, catalog)).toBeNull();
    expect(buildLinedItem({ dsp: 0, id: "block1", slot: 3 }, {} as never, catalog)).toBeNull();
  });

  it("finds the model category and the DSP room", () => {
    const { ctx } = harness({ dsp: { 0: { used: 10, budget: 75 }, 1: { used: 70, budget: 40 } } });
    expect(buildCategoryOf(ampBlock, ctx)).toBe("Amp");
    expect(buildCategoryOf(delayBlock, ctx)).toBe("Delay");
    expect(buildCategoryOf(namBlock, ctx)).toBe("");
    expect(buildCategoryOf({ dsp: 0, id: "block1", model: "plain" }, ctx)).toBe("Amp");
    expect(buildCategoryOf({ dsp: 0, id: "block1", model: "missing" }, ctx)).toBe("Amp");
    const noLists = harness();
    (noLists.ctx.server.catalog as unknown as CatalogWithLists).lists = [];
    expect(buildCategoryOf(ampBlock, noLists.ctx)).toBe("");
    const noCatalog = harness();
    noCatalog.ctx.server.catalog = null;
    expect(buildCategoryOf(ampBlock, noCatalog.ctx)).toBe("");
    expect(buildRoom(ampBlock, ctx)).toEqual({ left: 85, budget: 75 });
    expect(buildRoom(namBlock, ctx)).toEqual({ left: 100, budget: 75 });
    expect(buildRoom({ ...ampBlock, dsp: 9 }, ctx)).toBeNull();
    expect(buildRoom(ampBlock, harness({ dsp: { 0: { used: "x", budget: 75 } } }).ctx)).toBeNull();
    expect(buildRoom(ampBlock, harness({ dsp: { 0: { used: 10, budget: undefined } } }).ctx)).toBeNull();
    expect(buildRoom(ampBlock, harness({ dsp: null }).ctx)).toBeNull();
  });
});

describe("inspector block views", () => {
  it("explains route choices for each routing node", () => {
    const { ctx, server } = harness({ topology: ["SABJ", "AB"] });
    expect(routeChoice(server.state, { ...inputBlock, id: "split" })).toMatchObject({
      label: "Give lane B its own input",
    });
    expect(routeChoice(server.state, { ...inputBlock, id: "join" })?.label).toBe("Give lane B its own output");
    expect(routeChoice(server.state, { ...inputBlock, id: "inputB", dsp: 1 })?.label).toBe("Put the split back");
    expect(routeChoice(server.state, { ...inputBlock, id: "outputB", dsp: 1 })?.label).toBe("Put the mixer back");
    expect(routeChoice(server.state, { ...inputBlock, id: "split", dsp: 1 })).toBeNull();
    expect(routeChoice(server.state, { ...inputBlock, id: "other" })).toBeNull();
    expect(routeChoice(server.state, { ...inputBlock, id: "split" })).toBeTruthy();
    expect(routeChoice({ topology: ["A"] } as never, inputBlock)).toBeNull();
    expect(routeChoice({ topology: "x" } as never, inputBlock)).toBeNull();
    expect(routeChoice(null, inputBlock)).toBeNull();
    expect(routeChoice(server.state, { ...inputBlock, dsp: 2 })).toBeNull();
    const noJoin = harness({ topology: ["SAB", "AB"] });
    expect(routeChoice(noJoin.server.state, { ...inputBlock, id: "join" })).toBeNull();
  });

  it("builds a chain block's card and its capture, endpoint, split and place variants", () => {
    const { ctx } = harness({ dsp: { 0: { used: 10, budget: 75 }, 1: { used: 70, budget: 0 } } });
    expect(buildBlockView(null as never, ctx)).toBeNull();
    const amp = buildBlockView(ampBlock, ctx);
    expect(amp).toMatchObject({
      block: ampBlock,
      name: "US Double Nrm",
      kind: "Amp",
      isChain: true,
      isEnd: false,
      isNam: false,
      isSplit: false,
      isJoin: false,
      bypass: false,
      enabled: true,
      engine: "US Double Nrm",
      taken: null,
      costShare: 27,
      dspShare: 13,
      route: null,
      splitTypes: null,
      isPlace: false,
    });
    expect(amp?.status).toBe("Amp · mono");
    expect(buildBlockView({ ...ampBlock, stereo: true }, ctx)?.status).toBe("Amp · stereo");
    const nam = buildBlockView(namBlock, ctx);
    expect(nam).toMatchObject({
      name: "My Cap",
      kind: "NAM Amp",
      isNam: true,
      taken: {
        slot: 3,
        name: "My Cap",
        gear: "amp",
        icon: "abc",
        kind: "NAM Amp",
        urls: ["https://pics.example/abc.png"],
      },
      costShare: 47,
    });
    const noGear = harness({ captures: [{ slot: 3, name: "Plain", icon: "abc" }] });
    expect(buildBlockView(namBlock, noGear.ctx)?.taken).toMatchObject({ kind: "Not in the NAM library" });
    const end = buildBlockView(inputBlock, ctx);
    expect(end).toMatchObject({ isEnd: true, isChain: false, kind: "Input", costShare: null });
    expect(end?.status).toBe("Input");
    const noCostView = buildBlockView(irBlock, ctx);
    expect(noCostView).toMatchObject({ isChain: true, isNam: false, costShare: null, dspShare: 13 });
    const split = buildBlockView(splitBlock, ctx);
    expect(split).toMatchObject({ isSplit: true, splitTypes: expect.any(Array) });
    expect((split?.splitTypes as unknown as Array<Record<string, unknown>>)[0]).toEqual({
      label: "Y",
      symbol: "HD2_AppDSPFlowSplitY",
      on: true,
    });
    const place = buildBlockView(placeBlock, ctx);
    expect(place).toMatchObject({ isPlace: true, isChain: false, costShare: null, dspShare: 13, lane: 1, place: 2 });
    const noView = harness({ dsp: { 0: { used: 10 } }, topology: ["AB", "A"] });
    const noBudget = buildBlockView({ ...ampBlock, dsp: 1, id: "block9", model: "amp", stereo: true }, noView.ctx);
    expect(noBudget).toMatchObject({ costShare: 40, dspShare: null, route: null });
    const noDsp = harness({ dsp: null });
    expect(buildBlockView(ampBlock, noDsp.ctx)).toMatchObject({ costShare: 27, dspShare: null });
    const route = harness({ topology: ["AB", "SABJ"] });
    expect(buildBlockView({ ...inputBlock, id: "inputB" }, route.ctx)?.route).toEqual({
      label: "Put the split back",
      hint: "Lane B splits off lane A again instead of taking its own input.",
    });
  });
});

describe("inspector choice facts", () => {
  it("describes an in-use model with its share and stereo wording", () => {
    const { ctx, facts } = harness();
    const inUse = buildChoiceFacts(ampBlock, space, { symbol: "amp" }, ctx);
    expect(inUse).toEqual({
      pics: ["/assets/amp.png"],
      tintOf: [11, 22, 33],
      name: "US Double Nrm",
      mark: "in use",
      inUse: true,
      full: false,
      words: "US Double Nrm",
      share: "27%",
      why: "",
    });
    const stereoFull = buildChoiceFacts(ampBlock, { left: 10, budget: 75 }, { symbol: "amp", stereo: true }, ctx);
    expect(stereoFull).toMatchObject({
      name: "US Double Nrm",
      mark: "40%",
      inUse: false,
      full: true,
      share: "40%",
      why: "HX Edit needs 40% of DSP 1 free for it, 13% is free",
    });
    expect(stereoFull.words).toBe(
      "US Double Nrm (stereo): not enough room (HX Edit needs 40% of DSP 1 free for it, 13% is free)",
    );
    expect(buildChoiceFacts(ampBlock, null, { symbol: "amp" }, ctx)).toMatchObject({
      mark: "in use",
      share: "",
      full: false,
    });
    expect(buildChoiceFacts(delayBlock, space, { symbol: "delay" }, ctx)).toMatchObject({
      name: "Simple Delay",
      mark: "in use",
      share: "16%",
      words: "Simple Delay",
    });
    expect(buildChoiceFacts(ampBlock, space, { symbol: "delay" }, ctx)).toMatchObject({
      name: "Simple Delay",
      mark: "16%",
      share: "16%",
    });
    const noModel = buildChoiceFacts(ampBlock, space, { symbol: "missing", stereo: false }, ctx);
    expect(noModel).toEqual({
      pics: [],
      tintOf: [152, 152, 152],
      name: "missing",
      mark: "",
      inUse: false,
      full: false,
      words: "missing",
      share: "",
      why: "",
    });
    const notStereoSwitch = buildChoiceFacts(delayBlock, space, { symbol: "delay", stereo: true }, ctx);
    expect(notStereoSwitch.words).toBe("Simple Delay");
  });

  it("describes capture choices for matching, swapped and unavailable blocks", () => {
    const { ctx } = harness();
    const plain = buildChoiceFacts(ampBlock, space, { capture }, ctx);
    expect(plain).toEqual({
      pics: ["https://pics.example/abc.png"],
      tintOf: [176, 112, 224],
      name: "My Cap",
      mark: "47%",
      inUse: false,
      full: false,
      words: "My Cap (NAM Amp, IR slot 3)",
      share: "47%",
      why: "",
    });
    expect(buildChoiceFacts(ampBlock, null, { capture }, ctx)).toMatchObject({ share: "", mark: "" });
    const full = buildChoiceFacts(ampBlock, { left: 10, budget: 75 }, { capture }, ctx);
    expect(full).toMatchObject({
      mark: "47%",
      full: true,
      why: "HX Edit needs 47% of DSP 1 free for it, 13% is free",
    });
    expect(full.words).toBe(
      "My Cap (NAM Amp, IR slot 3): not enough room (HX Edit needs 47% of DSP 1 free for it, 13% is free)",
    );
    const nam = buildChoiceFacts(namBlock, space, { capture }, ctx);
    expect(nam).toMatchObject({
      mark: "in use",
      inUse: true,
      full: false,
      share: "",
      words: "My Cap (NAM Amp, IR slot 3)",
    });
    const namOther = buildChoiceFacts({ ...namBlock, slot: 4 }, space, { capture }, ctx);
    expect(namOther).toMatchObject({ mark: "slot 3", inUse: false, full: false, share: "" });
    const unnamed = buildChoiceFacts(ampBlock, space, { capture: { ...capture, name: "" } }, ctx);
    expect(unnamed.name).toBe("");
    expect(unnamed.words).toBe(" (NAM Amp, IR slot 3)");
    const _facts = ctx.blockFacts;
    expect(endpointChoices({ inputs: [] } as CatalogWithLists, inputBlock)).toEqual([]);
    void _facts;
  });
});

describe("inspector pick items and picker model", () => {
  it("lists capture groups, filtered captures and their notes", () => {
    const { ctx } = harness();
    const block = ampBlock;
    const source = pickSource();
    const all: PickItemsState = { pickedTab: "all", pickedKind: "", pickQuery: "" };
    expect(buildPickItems(block, source, all, ctx)).toEqual([
      { h: "NAM Amp" },
      { capture },
      { h: "NAM Pedal" },
      { capture: source.mine[1] },
    ]);
    expect(buildPickItems(block, source, { ...all, pickedKind: "NAM Amp" }, ctx)).toEqual([
      { capture },
      { capture: source.mine[1] },
    ]);
    expect(buildPickItems(block, source, { ...all, pickQuery: "ped" }, ctx)).toEqual([{ capture: source.mine[1] }]);
    expect(buildPickItems(block, source, { ...all, pickQuery: "zzz" }, ctx)).toEqual([
      { p: "No capture here matches." },
    ]);
    expect(
      buildPickItems(block, { ...source, mine: [] }, { pickedTab: "captures", pickedKind: "", pickQuery: "" }, ctx),
    ).toEqual([{ p: "No capture on the Floor yet. Put one there from the NAM library." }]);
    expect(
      buildPickItems(block, { ...source, mine: [] }, { pickedTab: "all", pickedKind: "NAM Amp", pickQuery: "" }, ctx),
    ).toEqual([{ p: "No NAM Amp capture on the Floor yet. Put one there from the NAM library." }]);
    expect(
      buildPickItems(
        block,
        { ...source, mine: [{ slot: 9, name: "Other", gear: "other" }] },
        { pickedTab: "all", pickedKind: "", pickQuery: "" },
        ctx,
      ),
    ).toEqual([{ h: "NAM Pedal" }, { capture: { slot: 9, name: "Other", gear: "other" } }]);
  });

  it("lists model symbols for a folder or a search", () => {
    const { ctx } = harness();
    const source = pickSource();
    const base: PickItemsState = { pickedTab: "Mono", pickedKind: "", pickQuery: "" };
    expect(buildPickItems(ampBlock, source, base, ctx)).toEqual([
      { symbol: "amp", stereo: false },
      { symbol: "plain", stereo: false },
    ]);
    expect(buildPickItems(ampBlock, source, { ...base, pickedTab: "Stereo" }, ctx)).toEqual([
      { symbol: "amp", stereo: true },
      { symbol: "delay", stereo: true },
    ]);
    expect(buildPickItems(ampBlock, source, { ...base, pickedTab: "Other" }, ctx)).toEqual([{ symbol: "delay" }]);
    expect(buildPickItems(ampBlock, source, { ...base, pickedTab: "Missing" }, ctx)).toEqual([
      { p: "Nothing matches that search." },
    ]);
    expect(buildPickItems(ampBlock, source, { ...base, pickQuery: "delay" }, ctx)).toEqual([
      { symbol: "delay", stereo: false },
    ]);
    expect(buildPickItems(ampBlock, source, { ...base, pickedTab: "Stereo", pickQuery: "delay" }, ctx)).toEqual([
      { symbol: "delay", stereo: true },
    ]);
    expect(buildPickItems(ampBlock, source, { ...base, pickQuery: "zzz" }, ctx)).toEqual([
      { p: "Nothing matches that search." },
    ]);
    const noModels = harness();
    noModels.ctx.server.catalog = { ...noModels.ctx.server.catalog } as never;
    delete (noModels.ctx.server.catalog as Record<string, unknown>).models;
    expect(buildPickItems(ampBlock, source, { ...base, pickQuery: "delay" }, noModels.ctx)).toEqual([
      { p: "Nothing matches that search." },
    ]);
  });

  it("builds a capture picker model with tabs, choices, lined and replaced markers", () => {
    const { ctx } = harness();
    const source = pickSource();
    const choices: PickChoices = {
      lists: source.lists,
      captures: source.captures,
      space,
      namCost: 35,
      group: source.lists[0],
      mine: source.mine,
      folders: source.folders,
    };
    const state: PickerViewState = {
      pickedCategory: "Amp",
      pickedTab: "all",
      pickedKind: "",
      pickQuery: "",
      lined: { dsp: 0, id: "block1", symbol: "amp" },
      replaced: { dsp: 0, id: "block1", was: "Old", until: 100 },
    };
    const model = buildPickerModel(namBlock, choices, state, ctx);
    expect(model).toMatchObject({
      space,
      captureCount: 2,
      captured: true,
      query: "",
      pickedKind: "",
      pickedTab: "all",
      canRemove: true,
      searchPlaceholder: "captures",
      replaced: null,
    });
    expect(model.categories).toEqual([
      { name: "Amp", tint: "1 2 3", on: false },
      { name: "Delay", tint: "", on: false },
    ]);
    expect(model.tabs).toEqual([
      { value: "", label: "All", count: 2, on: true },
      { value: "NAM Amp", label: "Amp", count: 1, on: false },
      { value: "NAM Pedal", label: "Pedal", count: 1, on: false },
    ]);
    const items = model.items as Array<Record<string, unknown>>;
    expect(items[0]).toEqual({ heading: "NAM Amp" });
    expect(items[1]).toMatchObject({
      choice: {
        name: "My Cap",
        item: { capture },
        key: "c:3",
        selected: false,
      },
    });
    expect(model.lined).toBeNull();
    const linedModel = buildPickerModel(ampBlock, choices, state, ctx);
    expect(linedModel.lined).toMatchObject({ key: "m:amp", name: "US Double Nrm", selected: true });
    const noLined = buildPickerModel(ampBlock, choices, { ...state, lined: null, replaced: null }, ctx);
    expect(noLined.lined).toBeNull();
    expect(noLined.replaced).toBeNull();
    const missingLined = buildPickerModel(
      ampBlock,
      choices,
      { ...state, lined: { dsp: 0, id: "block1", symbol: "missing" } },
      ctx,
    );
    expect(missingLined.lined).toBeNull();
    const otherBlock = buildPickerModel(
      ampBlock,
      choices,
      {
        ...state,
        lined: { dsp: 1, id: "block9", symbol: "amp" },
        replaced: { dsp: 1, id: "block9", was: "Old", until: 100 },
      },
      ctx,
    );
    expect(otherBlock.lined).toBeNull();
    expect(otherBlock.replaced).toBeNull();
    const captureLined = buildPickerModel(
      namBlock,
      choices,
      { ...state, lined: { dsp: 0, id: "block2", slot: 3 }, replaced: null },
      ctx,
    );
    expect(captureLined.lined).toMatchObject({ key: "c:3", item: { capture } });
  });

  it("builds a symbol picker model and a note item", () => {
    const { ctx } = harness();
    const source = pickSource();
    const state: PickerViewState = {
      pickedCategory: "Amp",
      pickedTab: "Mono",
      pickedKind: "",
      pickQuery: "",
      lined: null,
      replaced: null,
    };
    const choices: PickChoices = {
      lists: source.lists,
      captures: source.captures,
      space: null,
      namCost: 35,
      group: source.lists[0],
      mine: [],
      folders: source.folders,
    };
    const model = buildPickerModel(ampBlock, choices, state, ctx);
    expect(model).toMatchObject({ captured: false, searchPlaceholder: "amp" });
    expect(model.categories).toEqual([
      { name: "Amp", tint: "1 2 3", on: true },
      { name: "Delay", tint: "", on: false },
    ]);
    expect(model.tabs).toEqual([
      { value: "Mono", label: "Mono", count: 2, on: true },
      { value: "Stereo", label: "Stereo", count: 2, on: false },
      { value: "Other", label: "Other", count: 1, on: false },
    ]);
    expect((model.items as Array<Record<string, unknown>>)[0]).toMatchObject({
      choice: { name: "US Double Nrm", share: "", selected: false },
    });
    const noKind: PickerViewState = { ...state, pickedTab: "all", pickedKind: "", pickQuery: "", pickedCategory: "" };
    const noKindModel = buildPickerModel(ampBlock, { ...choices, mine: [] }, noKind, ctx);
    expect(noKindModel.searchPlaceholder).toBe("captures");
    expect((noKindModel.items as Array<Record<string, unknown>>)[0]).toEqual({
      note: "No capture on the Floor yet. Put one there from the NAM library.",
    });
    const withKind = buildPickerModel(ampBlock, choices, { ...noKind, pickedKind: "NAM Amp" }, ctx);
    expect(withKind.searchPlaceholder).toBe("NAM Amp");
    const noCategory = buildPickerModel(ampBlock, choices, { ...noKind, pickedTab: "Mono", pickedCategory: "" }, ctx);
    expect(noCategory.searchPlaceholder).toBe("models");
    const place = buildPickerModel(placeBlock, choices, noKind, ctx);
    expect(place.canRemove).toBe(false);
    const ignoredLined = buildPickerModel(
      ampBlock,
      choices,
      { ...noKind, lined: { dsp: 0, id: "block1", symbol: "amp" } },
      ctx,
    );
    expect(ignoredLined.lined).not.toBeNull();
  });
});

describe("inspector models", () => {
  it("sets the mode for adding, endpoint, edit, picker, empty and block views", () => {
    const { ctx } = harness();
    const picker = (target: Block) => ({ picked: target.id });
    const endpoint = (block: Block) => ({ endpoint: block.id });
    const base = {
      target: null,
      layout: "workbench",
      picking: false as const,
      panelTab: "block",
      coming: false,
      ctx,
      picker,
      endpoint,
    };
    const adding = {
      ...base,
      block: null,
      target: placeBlock,
      picking: { empty: true, adding: { name: "Amp", pics: [], until: 100, picked: null } },
    };
    expect(buildInspectorModel(adding)).toMatchObject({
      mode: "adding",
      block: placeBlock,
      realBlock: null,
      view: null,
      adding: { name: "Amp", pics: [], until: 100, picked: null, dsp: 0, lane: 1, place: 2 },
      picker: null,
      endpoint: null,
    });
    const endPick = { ...base, block: inputBlock, picking: { endpoint: true } };
    expect(buildInspectorModel(endPick)).toMatchObject({
      mode: "endpoint",
      endpoint: { endpoint: "inputA" },
      picker: null,
    });
    const editPick = { ...endPick, block: ampBlock, layout: "classicplus" };
    expect(buildInspectorModel(editPick)).toMatchObject({ mode: "edit", picker: null });
    const blockPick = { ...endPick, block: ampBlock, target: ampBlock };
    expect(buildInspectorModel(blockPick)).toMatchObject({ mode: "block", picker: null, view: { kind: "Amp" } });
    const emptyPick = { ...endPick, block: null };
    expect(buildInspectorModel(emptyPick)).toMatchObject({ mode: "empty" });
    const classic = { ...base, block: ampBlock, layout: "classicplus", target: ampBlock };
    expect(buildInspectorModel(classic)).toMatchObject({ mode: "edit", picker: { picked: "block1" } });
    const pickerBlock = { ...base, block: ampBlock, target: ampBlock, picking: { block: true } };
    expect(buildInspectorModel(pickerBlock)).toMatchObject({ mode: "picker", picker: { picked: "block1" } });
    const empty = { ...base, block: null };
    expect(buildInspectorModel(empty)).toMatchObject({ mode: "empty", picker: null });
    const pickerEmpty = { ...base, block: ampBlock, target: ampBlock, picking: { empty: true } };
    expect(buildInspectorModel(pickerEmpty)).toMatchObject({ mode: "picker", picker: { picked: "block1" } });
    const noTarget = { ...base, block: ampBlock };
    expect(buildInspectorModel(noTarget)).toMatchObject({ mode: "block", picker: null });
    const placeTarget = { ...base, block: null, target: placeBlock, picking: { block: true } };
    expect(buildInspectorModel(placeTarget)).toMatchObject({ view: null });
    const endPickNoBlock = { ...base, block: null, layout: "classicplus", picking: { endpoint: true } };
    expect(buildInspectorModel(endPickNoBlock)).toMatchObject({ mode: "edit" });
  });

  it("builds the endpoint model and the place target", () => {
    const { ctx } = harness();
    const choices = buildEndpointModel(inputBlock, { lined: null, replaced: null }, ctx);
    expect(choices).toMatchObject({
      input: true,
      side: "Input",
      lined: null,
      replaced: null,
    });
    const list = choices.choices as Array<Record<string, unknown>>;
    expect(list).toEqual([
      { route: 0, name: "Guitar", full: "Guitar", on: false, selected: false },
      { route: 1, name: "Mic", full: "Mic", on: true, selected: false },
    ]);
    const lined = buildEndpointModel(
      inputBlock,
      {
        lined: { dsp: 0, id: "inputA", route: 0 },
        replaced: { dsp: 0, id: "inputA", was: "Guitar", route: 0, until: 1 },
      },
      ctx,
    );
    expect(lined).toMatchObject({
      lined: { route: 0, name: "Guitar" },
      replaced: { was: "Guitar" },
    });
    expect((lined.choices as Array<Record<string, unknown>>)[0]?.selected).toBe(true);
    const wrongBlock = buildEndpointModel(
      inputBlock,
      { lined: { dsp: 1, id: "inputB", route: 0 }, replaced: { dsp: 1, id: "inputB", was: "x", route: 0, until: 1 } },
      ctx,
    );
    expect(wrongBlock.lined).toBeNull();
    expect(wrongBlock.replaced).toBeNull();
    const missingRoute = buildEndpointModel(
      inputBlock,
      {
        lined: { dsp: 0, id: "inputA", route: 9 },
        replaced: { dsp: 0, id: "inputA", was: "x", until: 1 },
      },
      ctx,
    );
    expect(missingRoute.lined).toBeNull();
    expect(missingRoute.replaced).toBeNull();
    const output = buildEndpointModel(outputBlock, { lined: null, replaced: null }, ctx);
    expect(output).toMatchObject({ input: false, side: "Output" });
    expect(placeTargetOf(false)).toMatchObject({
      dsp: 0,
      id: "",
      model: "",
      enabled: true,
      isPlace: true,
      lane: undefined,
      place: undefined,
    });
    expect(placeTargetOf({ dsp: 1, lane: 1, place: 3 })).toMatchObject({ dsp: 1, lane: 1, place: 3 });
  });

  it("sets the picker home and chooses its choices", () => {
    const { ctx } = harness();
    const state = { pickedCategory: "Delay", pickedTab: "Mono", pickedKind: "x", pickQuery: "q", lastCategory: "Amp" };
    setPickHome(namBlock, "captures", state, ctx);
    expect(state).toEqual({
      pickedCategory: "",
      pickedTab: "all",
      pickedKind: "NAM Amp",
      pickQuery: "",
      lastCategory: "Amp",
    });
    const ampState = { ...state, pickQuery: "y" };
    setPickHome(ampBlock, "captures", ampState, ctx);
    expect(ampState).toMatchObject({ pickedCategory: "", pickedTab: "all", pickedKind: "", pickQuery: "" });
    const modelState = { ...state, pickQuery: "z" };
    setPickHome(ampBlock, "models", modelState, ctx);
    expect(modelState).toMatchObject({ pickedCategory: "Amp", pickedTab: "", pickedKind: "", pickQuery: "" });
    const noCapture = harness({ captures: [{ slot: 3, name: "no gear" }] });
    const noGearState = { ...state, pickQuery: "z" };
    setPickHome(namBlock, "models", noGearState, noCapture.ctx);
    expect(noGearState).toMatchObject({ pickedCategory: "", pickedTab: "all", pickedKind: "" });

    const first = {
      pickedCategory: "Amp",
      pickedTab: "Missing",
      pickedKind: "Bogus",
      pickQuery: "q",
      lastCategory: "",
    };
    const chosen = choosePickChoices(ampBlock, first, ctx);
    expect(first.pickedTab).toBe("Mono");
    expect(first.pickedKind).toBe("");
    expect(chosen).toMatchObject({
      space: { left: 85, budget: 75 },
      namCost: 35,
      group: { name: "Amp" },
      mine: [],
    });
    expect(chosen.folders.map((folder) => folder.name)).toEqual(["Mono", "Stereo"]);
    const stereoBlock = { ...ampBlock, stereo: true };
    const stereoState = { ...first, pickedTab: "Mono" };
    choosePickChoices(stereoBlock, stereoState, ctx);
    expect(stereoState.pickedTab).toBe("Mono");
    const stereoMissing = { ...first, pickedTab: "Nope" };
    choosePickChoices(stereoBlock, stereoMissing, ctx);
    expect(stereoMissing.pickedTab).toBe("Stereo");
    const plainMissing = { ...first, pickedTab: "Nope" };
    choosePickChoices({ dsp: 0, id: "block1", model: "plain" }, plainMissing, ctx);
    expect(plainMissing.pickedTab).toBe("Mono");
    const allState = {
      pickedCategory: "Missing",
      pickedTab: "all",
      pickedKind: "NAM Amp",
      pickQuery: "",
      lastCategory: "",
    };
    const all = choosePickChoices(ampBlock, allState, ctx);
    expect(all.mine).toEqual([capture]);
    expect(all.group).toBeUndefined();
    expect(all.folders).toEqual([]);
    const capturesState = { ...allState, pickedTab: "captures" };
    const captured = choosePickChoices(ampBlock, capturesState, ctx);
    expect(capturesState.pickedTab).toBe("all");
    expect(captured.mine).toEqual([capture]);
    const noFolders = { ...first, pickedTab: "Nope" };
    const noFoldersCtx = harness();
    (noFoldersCtx.ctx.server.catalog as unknown as CatalogWithLists).lists = [{ name: "Amp", folders: [] }];
    choosePickChoices(ampBlock, noFolders, noFoldersCtx.ctx);
    expect(noFolders.pickedTab).toBe("");
    const noGroupState = { ...first, pickedCategory: "Missing" };
    choosePickChoices(ampBlock, noGroupState, ctx);
    expect(noGroupState.pickedTab).toBe("all");
  });
});

void (null as unknown as InspectorViewContext);
void (null as unknown as InspectorPickItem);
void (null as unknown as Lined);
void (null as unknown as Context);
