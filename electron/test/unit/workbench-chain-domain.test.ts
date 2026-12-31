import { describe, expect, it } from "vitest";

import * as chainIndex from "../../src/domain/workbench/chain";
import {
  WORKBENCH_DROP_REACH,
  WORKBENCH_INTO_PATH_2,
  WORKBENCH_NOTE_GAP,
  WORKBENCH_NOTE_LEAST,
  WORKBENCH_PLACES,
  sameBlock,
  workbenchMixNote,
  workbenchName,
  workbenchNearestSlot,
  workbenchNodeGaps,
  workbenchNoteRoom,
  workbenchPaths,
  workbenchShape,
  workbenchSplitNote,
} from "../../src/domain/workbench/chain/chain";
import type { ChainBlock, ChainPath, ChainSlot } from "../../src/domain/workbench/chain/chain";

const block = (dsp: number, id: string, extra: Partial<ChainBlock> = {}): ChainBlock => ({ dsp, id, ...extra });

describe("chain geometry", () => {
  it("exports its regular expressions and constants through the chain index", () => {
    expect(chainIndex.WORKBENCH_PLACES).toBe(WORKBENCH_PLACES);
    expect(WORKBENCH_PLACES).toBe(8);
    expect(WORKBENCH_DROP_REACH).toBe(44);
    expect(WORKBENCH_INTO_PATH_2[4]).toEqual(["A", "B"]);
    expect(WORKBENCH_INTO_PATH_2[3]).toEqual(["B"]);
    expect(WORKBENCH_NOTE_GAP).toBe(20);
    expect(WORKBENCH_NOTE_LEAST).toBe(40);
  });

  it("compares block references by dsp and id", () => {
    expect(sameBlock(null, { dsp: 0, id: "a" })).toBe(false);
    expect(sameBlock({ dsp: 0, id: "a" }, null)).toBe(false);
    expect(sameBlock({ dsp: 0, id: "a" }, { dsp: 0, id: "b" })).toBe(false);
    expect(sameBlock({ dsp: 0, id: "a" }, { dsp: 1, id: "a" })).toBe(false);
    expect(sameBlock({ dsp: 0, id: "a" }, { dsp: 0, id: "a" })).toBe(true);
  });

  it("finds the nearest slot within reach and rejects missing or distant slots", () => {
    const slots: ChainSlot[] = [
      { dsp: 0, lane: 0, place: 0, x: 10, y: 10 },
      { dsp: 1, lane: 1, place: 1, x: 20, y: 20 },
    ];
    expect(workbenchNearestSlot(undefined, 0, 0)).toBeNull();
    expect(workbenchNearestSlot(slots, 10, 10)).toEqual({ dsp: 0, lane: 0, place: 0 });
    expect(workbenchNearestSlot(slots, 19, 19)).toEqual({ dsp: 1, lane: 1, place: 1 });
    expect(workbenchNearestSlot([slots[0]!], 10 + 44, 10)).toBeNull();
    expect(workbenchNearestSlot([slots[0]!], 10, 10 + 44)).toBeNull();
    expect(workbenchNearestSlot([slots[0]!], 10 + 14, 10, 15)).toEqual({ dsp: 0, lane: 0, place: 0 });
    expect(workbenchNearestSlot([slots[0]!], 10 + 15, 10, 15)).toBeNull();
    expect(workbenchNearestSlot(slots, 11, 11)?.place).toBe(0);
  });

  it("names inputs and outputs from the catalog lists", () => {
    expect(workbenchName(["Guitar", "Mic"], "0")).toBe("");
    expect(workbenchName("Guitar", 0)).toBe("None");
    expect(workbenchName(["Guitar (noise gate)"], 0)).toBe("Guitar");
    expect(workbenchName(["Amp (a) (b)"], 0)).toBe("Amp");
    expect(workbenchName([42], 0)).toBe("None");
    expect(workbenchName(["Guitar"], 1)).toBe("Input 1");
    expect(workbenchName(null, 2)).toBe("Input 2");
    expect(workbenchName({}, 0)).toBe("None");
  });

  it("parses the S/A/B/J topology words", () => {
    expect(workbenchShape(undefined)).toBeNull();
    expect(workbenchShape(7)).toBeNull();
    expect(workbenchShape("A")).toEqual({ laneB: false, split: false, join: false });
    expect(workbenchShape("AB")).toEqual({ laneB: true, split: false, join: false });
    expect(workbenchShape("SAB")).toEqual({ laneB: true, split: true, join: false });
    expect(workbenchShape("ABJ")).toEqual({ laneB: true, split: false, join: true });
    expect(workbenchShape("SABJ")).toEqual({ laneB: true, split: true, join: true });
    expect(workbenchShape("B")).toBeNull();
    expect(workbenchShape("S")).toBeNull();
    expect(workbenchShape("SAJ")).toBeNull();
    expect(workbenchShape("SB")).toBeNull();
    expect(workbenchShape("X")).toBeNull();
    expect(workbenchShape("A")).toEqual({ laneB: false, split: false, join: false });
  });
});

describe("chain paths", () => {
  it("builds both paths with nodes, lanes, pending blocks and input names", () => {
    const blocks: ChainBlock[] = [
      block(0, "inputA", { input: 0 }),
      block(0, "outputA", { output: 4 }),
      block(0, "split", { position: 2, model: "HD2_AppDSPFlowSplitXOver", values: { Frequency: 100 } }),
      block(0, "join", { position: 6, values: { "A Level": -1.5, "B Level": 2 } }),
      block(0, "block1", { path: 0, position: 1 }),
      block(0, "block2", { path: 1, position: 4 }),
      block(0, "block3", { position: 2 }),
      block(0, "pending", { path: 1, position: 7 }),
      block(0, "block4", { path: 1, position: 8 }),
      block(0, "block5", { path: 1, position: 1.5 }),
      block(0, "not-a-block", { path: 1, position: 0 }),
      block(0, "block6", { path: 1, position: -1 }),
      block(1, "inputA", { input: 3 }),
      block(1, "inputB", { input: 1 }),
      block(1, "outputA", { output: 0 }),
      block(1, "outputB", { output: 1 }),
      block(1, "split", { position: 0 }),
      block(1, "join", { position: 4 }),
      block(1, "block1", { path: 1, position: 2 }),
    ];
    const paths = workbenchPaths(blocks, { inputs: ["Guitar", "Mic", "Aux"], outputs: ["Left", "Right"] }, [
      "SABJ",
      "AB",
    ]);
    expect(paths).toHaveLength(2);
    const [path0, path1] = paths;
    expect(path0).toMatchObject({
      dsp: 0,
      from: 2,
      to: 8,
      empty: false,
      input: { name: "Guitar" },
      output: { name: "Input 4" },
      inputB: null,
      outputB: null,
    });
    expect(path0?.a[1]?.id).toBe("block1");
    expect(path0?.a[2]?.id).toBe("block3");
    expect(path0?.a.filter(Boolean)).toHaveLength(2);
    expect(path0?.b?.[4]?.id).toBe("block2");
    expect(path0?.b?.[7]?.id).toBe("pending");
    expect(path0?.b?.[8]).toBeUndefined();
    expect(path0?.b?.filter(Boolean)).toHaveLength(2);
    expect(path0?.split?.id).toBe("split");
    expect(path0?.join?.id).toBe("join");
    expect(path1?.input).toEqual({ name: "Path 1", block: expect.objectContaining({ id: "inputA" }) });
    expect(path1?.inputB).toEqual({ name: "Path 1", block: expect.objectContaining({ id: "inputB" }) });
    expect(path1?.output).toEqual({ name: "Left", block: expect.objectContaining({ id: "outputA" }) });
    expect(path1?.outputB).toEqual({ name: "Right", block: expect.objectContaining({ id: "outputB" }) });
    expect(path1).toMatchObject({ from: 0, to: 8, split: null, join: null, empty: false });
  });

  it("falls back to inferred shapes when the topology is missing", () => {
    const input = block(0, "inputB", { input: 1 });
    const output = block(0, "outputB", { output: 2 });
    const blocks = [input, output, block(0, "block1", { path: 1, position: 1 })];
    const [withOwn] = workbenchPaths(blocks, { inputs: ["Guitar", "Mic"], outputs: ["Left", "Right"] });
    expect(withOwn?.inputB).toEqual({ name: "Mic", block: expect.objectContaining({ id: "inputB" }) });
    expect(withOwn?.outputB).toEqual({ name: "Input 2", block: expect.objectContaining({ id: "outputB" }) });
    expect(withOwn).toMatchObject({ from: 0, to: 8, split: null, join: null });

    const joined = workbenchPaths(
      [
        block(0, "split", { position: 1 }),
        block(0, "join", { position: 5 }),
        output,
        block(0, "block1", { path: 1, position: 3 }),
      ],
      { outputs: ["Left", "Right", "Both"] },
    )[0];
    expect(joined).toMatchObject({ from: 1, to: 5, outputB: null });
    expect(joined?.split?.id).toBe("split");
    expect(joined?.join?.id).toBe("join");
  });

  it("keeps a lane B path only when the b lane or its own input exists", () => {
    const [path0, path1] = workbenchPaths([], { inputs: ["Guitar"] });
    for (const path of [path0, path1]) {
      expect(path).toMatchObject({
        b: null,
        from: null,
        to: null,
        split: null,
        join: null,
        inputB: null,
        outputB: null,
      });
      expect(path?.empty).toBe(true);
    }
    const [nullBlocks] = workbenchPaths(null);
    expect(nullBlocks?.empty).toBe(true);
    const [bLane] = workbenchPaths([block(0, "block1", { path: 1, position: 0 })]);
    expect(bLane?.b?.[0]?.id).toBe("block1");
    expect(bLane?.from).toBe(0);
    expect(bLane?.to).toBe(8);
  });

  it("clamps split and join positions to the places", () => {
    const [path] = workbenchPaths(
      [
        block(0, "split", { position: 20 }),
        block(0, "join", { position: -3 }),
        block(0, "block1", { path: 1, position: 2 }),
      ],
      {},
      ["SABJ"],
    );
    expect(path?.from).toBe(2);
    expect(path?.to).toBe(3);
    const [none] = workbenchPaths(
      [block(0, "split", { position: "x" as unknown as number }), block(0, "join", { position: 99 })],
      {},
      ["SABJ"],
    );
    expect(none).toMatchObject({ from: 0, to: 8 });
    const [crossed] = workbenchPaths([block(0, "split", { position: 6 }), block(0, "join", { position: 2 })], {}, [
      "SABJ",
    ]);
    expect(crossed).toMatchObject({ from: 6, to: 6 });
    const [shapeOnly] = workbenchPaths([block(0, "block1", { path: 1, position: 0 })], {}, ["A"]);
    expect(shapeOnly?.b?.[0]?.id).toBe("block1");
    const [zeroInputs] = workbenchPaths([
      block(0, "inputB", { input: 0 }),
      block(0, "outputB", { output: 0 }),
      block(0, "block1", { path: 1, position: 0 }),
    ]);
    expect(zeroInputs).toMatchObject({ inputB: null, outputB: null, from: 0, to: 8 });
    const [, fedInput] = workbenchPaths(
      [block(0, "outputA", { output: 4 }), block(1, "inputB", { input: 0 })],
      { inputs: ["Guitar"] },
      [],
    );
    expect(fedInput?.inputB).toEqual({ name: "Path 1", block: expect.objectContaining({ id: "inputB" }) });
  });
});

describe("chain notes", () => {
  const format = (key: string, value: unknown): string => `${key}=${String(value)}`;

  it("describes every split model and ignores unknown ones", () => {
    expect(workbenchSplitNote(null, format)).toBe("");
    expect(workbenchSplitNote(block(0, "split"), format)).toBe("");
    const y = (values: Record<string, number>): ChainBlock =>
      block(0, "split", { model: "HD2_AppDSPFlowSplitY", values });
    expect(workbenchSplitNote(y({}), format)).toBe("evenly to lanes A and B");
    expect(workbenchSplitNote(y({ BalanceA: 0.5, BalanceB: 0.5 }), format)).toBe("evenly to lanes A and B");
    expect(workbenchSplitNote(y({ BalanceA: 0.2, BalanceB: 0.8 }), format)).toBe("A BalanceA=0.2, B BalanceB=0.8");
    expect(
      workbenchSplitNote(block(0, "split", { model: "HD2_AppDSPFlowSplitAB", values: { RouteTo: 1 } }), format),
    ).toBe("RouteTo=1");
    expect(workbenchSplitNote(block(0, "split", { model: "HD2_AppDSPFlowSplitAB", values: {} }), format)).toBe("");
    expect(
      workbenchSplitNote(block(0, "split", { model: "HD2_AppDSPFlowSplitXOver", values: { Frequency: 120 } }), format),
    ).toBe("at Frequency=120");
    expect(workbenchSplitNote(block(0, "split", { model: "HD2_AppDSPFlowSplitXOver", values: {} }), format)).toBe("");
    expect(
      workbenchSplitNote(block(0, "split", { model: "HD2_AppDSPFlowSplitDyn", values: { Threshold: -20 } }), format),
    ).toBe("over Threshold=-20");
    expect(workbenchSplitNote(block(0, "split", { model: "HD2_AppDSPFlowSplitDyn", values: {} }), format)).toBe("");
    expect(workbenchSplitNote(block(0, "split", { model: "HD2_Other" }), format)).toBe("");
  });

  it("formats the mixer levels", () => {
    expect(workbenchMixNote(null)).toBe("");
    expect(workbenchMixNote(block(0, "join"))).toBe("");
    expect(workbenchMixNote(block(0, "join", { values: { "A Level": -1.5, "B Level": 2 } }))).toBe(
      "A −1.5 dB, B 2.0 dB",
    );
    expect(
      workbenchMixNote(
        block(0, "join", { values: { "A Level": "x", "B Level": 0 } as unknown as Record<string, number> }),
      ),
    ).toBe("A ?, B 0.0 dB");
  });

  it("offers only the split and join gaps that keep the nodes valid", () => {
    const path = (over: Partial<ChainPath>): ChainPath => ({
      dsp: 0,
      input: null,
      output: null,
      a: Array(8).fill(null),
      b: [null, block(0, "block1"), null, null, block(0, "block2"), null, null, null],
      from: 2,
      to: 7,
      split: block(0, "split"),
      join: block(0, "join"),
      inputB: null,
      outputB: null,
      empty: false,
      ...over,
    });
    expect(workbenchNodeGaps(null, "split")).toEqual([]);
    expect(workbenchNodeGaps({ ...path({}), b: null }, "split")).toEqual([]);
    expect(workbenchNodeGaps(path({ split: null }), "split")).toEqual([]);
    expect(workbenchNodeGaps(path({ join: null }), "join")).toEqual([]);
    expect(workbenchNodeGaps(path({}), "split")).toEqual([0, 1]);
    expect(workbenchNodeGaps(path({}), "join")).toEqual([5, 6, 7, 8]);
    expect(workbenchNodeGaps(path({ b: Array(8).fill(null), to: 5, from: 2 }), "split")).toEqual([0, 1, 2, 3, 4]);
    expect(workbenchNodeGaps(path({ b: Array(8).fill(null), to: 5, from: 2 }), "join")).toEqual([3, 4, 5, 6, 7, 8]);
  });

  it("measures the note room for a split or join tag", () => {
    expect(workbenchNoteRoom("split", 100, 300)).toBe(80);
    expect(workbenchNoteRoom("split", 100, 300, 5)).toBe(85);
    expect(workbenchNoteRoom("join", 0, 100)).toBe(80);
    expect(workbenchNoteRoom("join", 0, 60)).toBe(40);
    expect(workbenchNoteRoom("join", 0, 59)).toBe(0);
    expect(workbenchNoteRoom("join", 200, 100)).toBe(0);
  });
});
