import { describe, expect, it } from "vitest";

import {
  WORKBENCH_LAYOUTS,
  WORKBENCH_SIDE_FIRST,
  WORKBENCH_SIZES,
  workbenchLayoutOf,
  workbenchPlaces,
  workbenchRailOn,
  workbenchSizes,
  workbenchSwitch,
  workbenchSwitchSide,
  workbenchView,
} from "../../src/domain/workbench/chain/layout";
import type { WorkbenchViewState } from "../../src/domain/workbench/chain/layout";
import {
  WORKBENCH_ADD_SELECT_MS,
  WORKBENCH_DOUBLE_MS,
  WORKBENCH_PICK_HOLD_MS,
  WORKBENCH_SCENE_SETTLE_MS,
  WORKBENCH_SWAP_REPEAT_MS,
  workbenchAddFollow,
  workbenchAddSelect,
  workbenchPick,
  workbenchPicked,
  workbenchPresetKey,
  workbenchSceneSettled,
  workbenchSecondClick,
  workbenchSwapRepeat,
} from "../../src/domain/workbench/chain/selection";
import type { AddFollow, PickHold } from "../../src/domain/workbench/chain/selection";

const view = (state: Partial<WorkbenchViewState>): WorkbenchViewState => ({
  drawer: "",
  half: "",
  full: "",
  ...state,
});

describe("layout rules", () => {
  it("describes the built layouts and their panel sizes", () => {
    expect(workbenchLayoutOf("workbench")).toBe("workbench");
    expect(workbenchLayoutOf("classicplus")).toBe("classicplus");
    expect(workbenchLayoutOf("stage")).toBe("stage");
    expect(workbenchLayoutOf("classic")).toBe("workbench");
    expect(workbenchLayoutOf("constructor")).toBe("workbench");
    expect(workbenchLayoutOf(42)).toBe("workbench");
    expect(workbenchLayoutOf(null)).toBe("workbench");
    expect(Object.keys(WORKBENCH_LAYOUTS).sort()).toEqual(["classicplus", "stage", "workbench"]);
    expect(WORKBENCH_SIZES.look).toEqual(["half", "full"]);
    expect(workbenchSizes("stage").look).toEqual(["full"]);
    expect(workbenchSizes("stage").level).toEqual(["full"]);
    expect(workbenchSizes("workbench")).toBe(WORKBENCH_SIZES);
  });

  it("handles rail and open actions for drawer, half and full panels", () => {
    expect(workbenchView(null, "rail", "presets", "workbench")).toEqual({ drawer: "presets", half: "", full: "" });
    expect(workbenchView(view({ drawer: "presets" }), "rail", "presets", "workbench")).toEqual({
      drawer: "",
      half: "",
      full: "",
    });
    expect(workbenchView(view({ drawer: "captures" }), "rail", "presets", "workbench")).toEqual({
      drawer: "presets",
      half: "",
      full: "",
    });
    expect(workbenchView(view({ half: "look", full: "library" }), "rail", "look", "workbench")).toEqual({
      drawer: "",
      half: "look",
      full: "",
    });
    expect(workbenchView(view({ half: "look", drawer: "captures" }), "rail", "irs", "workbench")).toEqual({
      drawer: "irs",
      half: "",
      full: "",
    });
    expect(workbenchView(view({ half: "look", drawer: "captures" }), "rail", "irs", "classicplus")).toEqual({
      drawer: "irs",
      half: "look",
      full: "",
    });
    expect(workbenchView(view({ full: "library" }), "rail", "library", "workbench")).toEqual({
      drawer: "",
      half: "",
      full: "",
    });
    expect(workbenchView(view({ full: "presets" }), "rail", "library", "workbench")).toEqual({
      drawer: "",
      half: "",
      full: "library",
    });
    expect(workbenchView(view({ full: "library" }), "rail", "presets", "workbench")).toEqual({
      drawer: "presets",
      half: "",
      full: "",
    });
    expect(workbenchView(view({ full: "presets" }), "rail", "presets", "workbench")).toEqual({
      drawer: "presets",
      half: "",
      full: "",
    });
    expect(workbenchView(view({ full: "library" }), "open", "presets", "workbench")).toEqual({
      drawer: "presets",
      half: "",
      full: "",
    });
    expect(workbenchView(view({ full: "presets" }), "open", "look", "workbench")).toEqual({
      drawer: "",
      half: "look",
      full: "",
    });
    expect(workbenchView(view({ half: "look" }), "open", "presets", "workbench")).toEqual({
      drawer: "presets",
      half: "",
      full: "",
    });
    expect(workbenchView(view({ full: "presets" }), "open", "presets", "workbench")).toEqual({
      drawer: "presets",
      half: "",
      full: "",
    });
  });

  it("handles expand, shrink, back, close, escape, select and goto", () => {
    expect(workbenchView(view({ half: "look" }), "expand", "look", "workbench")).toEqual({
      drawer: "",
      half: "look",
      full: "look",
    });
    expect(workbenchView(view({ half: "look", full: "library" }), "expand", "look", "workbench")).toEqual({
      drawer: "",
      half: "look",
      full: "look",
    });
    expect(workbenchView(view({ half: "look" }), "expand", "presets", "workbench")).toEqual({
      drawer: "",
      half: "",
      full: "presets",
    });
    expect(workbenchView(view({ full: "look" }), "shrink", "look", "workbench")).toEqual({
      drawer: "",
      half: "look",
      full: "",
    });
    expect(workbenchView(view({ full: "look" }), "shrink", "look", "stage")).toEqual({
      drawer: "",
      half: "",
      full: "",
    });
    expect(workbenchView(view({ full: "presets" }), "shrink", "presets", "workbench")).toEqual({
      drawer: "presets",
      half: "",
      full: "",
    });
    expect(workbenchView(view({ full: "library" }), "shrink", "library", "workbench")).toEqual({
      drawer: "",
      half: "",
      full: "",
    });
    expect(workbenchView(view({ full: "look" }), "back", "look", "workbench")).toEqual({
      drawer: "",
      half: "",
      full: "",
    });
    expect(
      workbenchView(view({ drawer: "presets", half: "look", full: "library" }), "close", "library", "workbench"),
    ).toEqual({ drawer: "presets", half: "look", full: "" });
    expect(workbenchView(view({ drawer: "presets" }), "close", "presets", "workbench")).toEqual({
      drawer: "",
      half: "",
      full: "",
    });
    expect(workbenchView(view({ drawer: "presets" }), "close", "presets", "classicplus")).toEqual({
      drawer: "presets",
      half: "",
      full: "",
    });
    expect(workbenchView(view({ half: "look", full: "library" }), "escape", "look", "workbench")).toEqual({
      drawer: "",
      half: "look",
      full: "",
    });
    expect(workbenchView(view({ half: "look" }), "escape", "look", "workbench")).toEqual({
      drawer: "",
      half: "",
      full: "",
    });
    expect(workbenchView(view({ half: "level", drawer: "captures" }), "select", "level", "workbench")).toEqual({
      drawer: "captures",
      half: "",
      full: "",
    });
    expect(workbenchView(view({ half: "look", full: "library" }), "goto", "look", "workbench")).toEqual({
      drawer: "",
      half: "",
      full: "",
    });
    expect(workbenchView(view({ drawer: "captures" }), "unknown", "look", "workbench")).toEqual({
      drawer: "captures",
      half: "",
      full: "",
    });
  });

  it("computes which rail button is on", () => {
    expect(workbenchRailOn(null, "look", "workbench")).toBe(false);
    expect(workbenchRailOn(view({ full: "library" }), "look", "workbench")).toBe(false);
    expect(workbenchRailOn(view({ full: "look" }), "look", "workbench")).toBe(true);
    expect(workbenchRailOn(view({ drawer: "look" }), "look", "workbench")).toBe(true);
    expect(workbenchRailOn(view({ half: "look" }), "look", "workbench")).toBe(true);
    expect(workbenchRailOn(view({ drawer: "look", full: "library" }), "look", "workbench")).toBe(false);
    expect(workbenchRailOn(view({ drawer: "presets" }), "presets", "classicplus")).toBe(true);
    expect(workbenchRailOn(view({ half: "presets" }), "presets", "classicplus")).toBe(false);
  });

  it("switches layouts while moving panels that the target layout cannot show", () => {
    expect(workbenchSwitch(null, "stage")).toEqual({ drawer: "", half: "", full: "" });
    expect(workbenchSwitch(view({ drawer: "captures", half: "look" }), "stage")).toEqual({
      drawer: "captures",
      half: "",
      full: "look",
    });
    expect(workbenchSwitch(view({ drawer: "captures", half: "look", full: "library" }), "stage")).toEqual({
      drawer: "captures",
      half: "",
      full: "library",
    });
    expect(workbenchSwitch(view({ drawer: "presets", full: "library" }), "workbench")).toEqual({
      drawer: "presets",
      half: "",
      full: "library",
    });
    expect(workbenchSwitch(view({}), "classicplus")).toEqual({
      drawer: WORKBENCH_SIDE_FIRST,
      half: "",
      full: "",
    });
    expect(workbenchSwitch(view({ drawer: "captures" }), "classicplus")).toEqual({
      drawer: "captures",
      half: "",
      full: "",
    });
    expect(workbenchSwitch(view({ drawer: "presets", half: "look" }), "workbench")).toEqual({
      drawer: "",
      half: "look",
      full: "",
    });
    expect(workbenchSwitch(view({ drawer: "presets", half: "look" }), "classicplus")).toEqual({
      drawer: "presets",
      half: "look",
      full: "",
    });
  });

  it("places panels differently in the classicplus, stage and workbench layouts", () => {
    const state = view({ drawer: "captures", half: "look", full: "library" });
    expect(workbenchPlaces("classicplus", state)).toEqual({
      rail: "side",
      sidebar: true,
      drawer: "captures",
      half: "",
      full: "library",
      chain: false,
    });
    expect(workbenchPlaces("stage", state)).toEqual({
      rail: "glass",
      sidebar: false,
      drawer: "",
      half: "",
      full: "library",
      chain: false,
    });
    expect(workbenchPlaces("workbench", { half: "look" })).toEqual({
      rail: "rail",
      sidebar: false,
      drawer: "",
      half: "look",
      full: "",
      chain: true,
    });
    expect(workbenchPlaces("classicplus", null).drawer).toBe("");
  });

  it("switches side layouts and tracks the auto-opened drawer", () => {
    expect(workbenchSwitchSide(view({ drawer: "presets" }), "classicplus", "workbench", true)).toEqual({
      view: view({ drawer: "" }),
      auto: false,
    });
    expect(workbenchSwitchSide(view({ drawer: "captures" }), "classicplus", "workbench", true)).toEqual({
      view: view({ drawer: "captures" }),
      auto: false,
    });
    expect(workbenchSwitchSide(view({}), "classicplus", "classicplus", true)).toEqual({
      view: view({ drawer: "presets" }),
      auto: true,
    });
    expect(workbenchSwitchSide(view({}), "classicplus", "classicplus", false)).toEqual({
      view: view({ drawer: "presets" }),
      auto: false,
    });
    expect(workbenchSwitchSide(view({}), "workbench", "classicplus", false)).toEqual({
      view: view({ drawer: "presets" }),
      auto: true,
    });
    expect(workbenchSwitchSide(view({ drawer: "presets" }), "workbench", "classicplus", false)).toEqual({
      view: view({ drawer: "presets" }),
      auto: false,
    });
  });
});

describe("selection and click timing", () => {
  const state = {
    selected: { dsp: 0, id: "block1" },
    preset: { setlist: 1, number: 2 },
    blocks: [{ dsp: 0, id: "block1", model: "amp", position: 0, path: 0 }],
  };

  it("keys a preset and records a follow request", () => {
    expect(workbenchPresetKey(null)).toBe("");
    expect(workbenchPresetKey({})).toBe("");
    expect(workbenchPresetKey({ preset: null })).toBe("");
    expect(workbenchPresetKey(state)).toBe("1:2");
    const follow = workbenchAddFollow({ dsp: 1, lane: 0, place: 2, symbol: "amp", slot: 3 }, state, 100);
    expect(follow).toEqual({
      dsp: 1,
      lane: 0,
      place: 2,
      symbol: "amp",
      slot: 3,
      was: { dsp: 0, id: "block1" },
      preset: "1:2",
      until: 100 + WORKBENCH_ADD_SELECT_MS,
    });
    expect(workbenchAddFollow({ dsp: 0, lane: 0, place: 0 }, null, 5)).toMatchObject({ was: null, preset: "" });
  });

  it("settles an add follow to the added block, the current selection or a timeout", () => {
    expect(workbenchAddSelect(null, state, "nam", 0)).toEqual({ select: null, done: true });
    expect(workbenchAddSelect({ dsp: 0, lane: 0, place: 0, was: null, preset: "", until: 10 }, null, "nam", 0)).toEqual(
      { select: null, done: false },
    );
    const follow: AddFollow = {
      dsp: 0,
      lane: 0,
      place: 1,
      symbol: "amp",
      was: { dsp: 0, id: "block1" },
      preset: "1:2",
      until: 1000,
    };
    const addedState = {
      selected: { dsp: 0, id: "block1" },
      preset: { setlist: 1, number: 2 },
      blocks: [...state.blocks, { dsp: 0, id: "block2", model: "amp", position: 1, path: 0 }],
    };
    expect(workbenchAddSelect(follow, addedState, "nam", 0)).toEqual({
      select: { dsp: 0, id: "block2" },
      done: true,
    });
    const selectedAdded = { ...addedState, selected: { dsp: 0, id: "block2" } };
    expect(workbenchAddSelect(follow, selectedAdded, "nam", 0)).toEqual({ select: null, done: true });
    expect(workbenchAddSelect(follow, { ...addedState, preset: { setlist: 1, number: 3 } }, "nam", 0)).toEqual({
      select: null,
      done: true,
    });
    expect(workbenchAddSelect(follow, { ...addedState, selected: { dsp: 0, id: "other" } }, "nam", 0)).toEqual({
      select: null,
      done: true,
    });
    expect(workbenchAddSelect(follow, addedState, "nam", 1001)).toEqual({ select: null, done: true });
    expect(workbenchAddSelect(follow, state, "nam", 0)).toEqual({ select: null, done: false });
    expect(workbenchAddSelect(follow, { blocks: state.blocks }, "nam", 0)).toEqual({
      select: null,
      done: false,
    });
    expect(workbenchAddSelect({ ...follow, symbol: "nam", slot: 3 }, state, "nam", 0)).toEqual({
      select: null,
      done: false,
    });
  });

  it("holds a picked block until the reading or the selection catches up", () => {
    const pick: PickHold = {
      dsp: 0,
      id: "block1",
      from: [{ dsp: 0, id: "block9" }],
      until: 100 + WORKBENCH_PICK_HOLD_MS,
    };
    expect(workbenchPicked(null, state.selected, state.blocks, 0)).toEqual({ pick: null, selected: state.selected });
    expect(workbenchPicked(pick, state.selected, state.blocks, 0)).toEqual({ pick: null, selected: state.selected });
    expect(workbenchPicked(pick, { dsp: 0, id: "block9" }, state.blocks, 0).pick).toBe(pick);
    expect(workbenchPicked(pick, { dsp: 0, id: "block9" }, state.blocks, 0).selected).toEqual({
      dsp: 0,
      id: "block1",
    });
    expect(workbenchPicked(pick, null, state.blocks, 0)).toEqual({
      pick,
      selected: { dsp: 0, id: "block1" },
    });
    expect(workbenchPicked(pick, { dsp: 0, id: "block9" }, [], 0)).toEqual({
      pick: null,
      selected: { dsp: 0, id: "block9" },
    });
    expect(workbenchPicked(pick, { dsp: 1, id: "block9" }, state.blocks, 0).pick).toBeNull();
    expect(workbenchPicked(pick, { dsp: 0, id: "block9" }, state.blocks, 2601).pick).toBeNull();
    expect(workbenchPicked(pick, { dsp: 0, id: "block9" }, null, 0).pick).toBeNull();
    const noFrom = { ...pick, from: undefined } as unknown as PickHold;
    expect(workbenchPicked(noFrom, null, state.blocks, 0)).toEqual({
      pick: noFrom,
      selected: { dsp: 0, id: "block1" },
    });
  });

  it("starts and extends a pick hold with at most six earlier selections", () => {
    expect(workbenchPick({ dsp: 0, id: "a" }, null, null, 10)).toEqual({
      dsp: 0,
      id: "a",
      from: [],
      until: 10 + WORKBENCH_PICK_HOLD_MS,
    });
    expect(workbenchPick({ dsp: 0, id: "a" }, null, { dsp: 1, id: "b" }, 10).from).toEqual([{ dsp: 1, id: "b" }]);
    let held: PickHold | null = null;
    for (let i = 0; i < 8; i++) held = workbenchPick({ dsp: 0, id: "b" + i }, held, null, i);
    expect(held?.from).toHaveLength(6);
    expect(held?.from[0]?.id).toBe("b1");
  });

  it("settles a scene only after the same signature holds long enough", () => {
    expect(WORKBENCH_SCENE_SETTLE_MS).toBe(700);
    expect(workbenchSceneSettled(null, "k", "s", 100)).toEqual({
      settled: false,
      track: { key: "k", sig: "s", since: 100 },
    });
    const track = { key: "k", sig: "s", since: 100 };
    expect(workbenchSceneSettled(track, "k", "s", 799)).toEqual({ settled: false, track });
    expect(workbenchSceneSettled(track, "k", "s", 800)).toEqual({ settled: true, track });
    expect(workbenchSceneSettled(track, "other", "s", 800)).toEqual({
      settled: false,
      track: { key: "other", sig: "s", since: 800 },
    });
    expect(workbenchSceneSettled(track, "k", "other", 800).settled).toBe(false);
  });

  it("recognises a second click in the window", () => {
    expect(WORKBENCH_DOUBLE_MS).toBe(500);
    expect(workbenchSecondClick(null, "k", 10)).toEqual({ double: false, last: { key: "k", at: 10 } });
    expect(workbenchSecondClick({ key: "k", at: 10 }, "k", 510)).toEqual({ double: true, last: null });
    expect(workbenchSecondClick({ key: "k", at: 10 }, "k", 511).double).toBe(false);
    expect(workbenchSecondClick({ key: "k", at: 10 }, "k", 9).double).toBe(false);
    expect(workbenchSecondClick({ key: "k", at: 10 }, "other", 20).double).toBe(false);
  });

  it("repeats a swap only for the same block and choice soon after", () => {
    expect(WORKBENCH_SWAP_REPEAT_MS).toBe(1500);
    const asked = { dsp: 0, id: "block1", at: 100, symbol: "amp", stereo: true };
    const blockRef = { dsp: 0, id: "block1" };
    expect(workbenchSwapRepeat(null, blockRef, { symbol: "amp", stereo: true }, 100)).toBe(false);
    expect(workbenchSwapRepeat(asked, null, { symbol: "amp", stereo: true }, 100)).toBe(false);
    expect(workbenchSwapRepeat(asked, blockRef, null, 100)).toBe(false);
    expect(workbenchSwapRepeat(asked, blockRef, { symbol: "amp", stereo: true }, 1599)).toBe(true);
    expect(workbenchSwapRepeat(asked, blockRef, { symbol: "amp", stereo: true }, 1600)).toBe(false);
    expect(workbenchSwapRepeat(asked, blockRef, { symbol: "amp", stereo: false }, 100)).toBe(false);
    expect(workbenchSwapRepeat(asked, blockRef, { symbol: "other" }, 100)).toBe(false);
    expect(workbenchSwapRepeat({ dsp: 0, id: "block1", at: 100, slot: 4 }, blockRef, { slot: 4 }, 100)).toBe(true);
    expect(workbenchSwapRepeat({ dsp: 0, id: "block1", at: 100, slot: 4 }, blockRef, { slot: 5 }, 100)).toBe(false);
    expect(workbenchSwapRepeat({ ...asked, stereo: undefined }, blockRef, { symbol: "amp" }, 100)).toBe(true);
  });
});
