import { describe, expect, it } from "vitest";

import * as historyIndex from "../../src/domain/workbench/history";
import { workbenchOwnSteps, workbenchRedo, workbenchUndoRedo } from "../../src/domain/workbench/history/history";
import { workbenchAdded, workbenchPending } from "../../src/domain/workbench/history/pending";
import type { PendingBlock, PendingChange } from "../../src/domain/workbench/history/pending";

const block = (dsp: number, id: string, extra: Partial<PendingBlock> = {}): PendingBlock => ({ dsp, id, ...extra });
const change = (patch: Partial<PendingChange>): PendingChange => ({
  dsp: 0,
  place: 0,
  lane: 0,
  ...patch,
});

describe("undo availability", () => {
  it("tracks HX Edit's undo position in the own-steps ring", () => {
    expect(historyIndex.workbenchOwnSteps).toBe(workbenchOwnSteps);
    expect(workbenchOwnSteps(undefined, 5, "0:1", 20)).toEqual({ preset: "0:1", at: 5, steps: 0 });
    expect(workbenchOwnSteps(undefined, "5", "0:1", 20)).toEqual({ preset: "0:1", at: null, steps: null });
    expect(workbenchOwnSteps({ preset: "1:2" }, 5, undefined, 20)).toEqual({ preset: "1:2", at: 5, steps: 0 });
    expect(workbenchOwnSteps({ preset: "1:2" }, undefined, undefined, 20)).toEqual({
      preset: "1:2",
      at: null,
      steps: null,
    });
    expect(workbenchOwnSteps({ preset: "1:2", at: 5, steps: 3 }, 5, "1:2", 20)).toEqual({
      preset: "1:2",
      at: 5,
      steps: 3,
    });
    expect(workbenchOwnSteps({ preset: "1:2", at: 5, steps: 3 }, 6, "2:3", 20)).toEqual({
      preset: "2:3",
      at: 6,
      steps: 0,
    });
    expect(workbenchOwnSteps({ preset: "1:2", at: 5, steps: 3 }, 6, "1:2", 20)).toEqual({
      preset: "1:2",
      at: 6,
      steps: 4,
    });
    expect(workbenchOwnSteps({ preset: "1:2", at: 5, steps: 3 }, 4, "1:2", 20)).toEqual({
      preset: "1:2",
      at: 4,
      steps: 2,
    });
    expect(workbenchOwnSteps({ preset: "1:2", at: 19, steps: 3 }, 1, "1:2", 20)).toEqual({
      preset: "1:2",
      at: 1,
      steps: 5,
    });
    expect(workbenchOwnSteps({ preset: "1:2", at: 1, steps: 3 }, 19, "1:2", 20)).toEqual({
      preset: "1:2",
      at: 19,
      steps: 1,
    });
    expect(workbenchOwnSteps({ preset: "1:2", at: 18, steps: 0 }, 2, "1:2", 20)).toEqual({
      preset: "1:2",
      at: 2,
      steps: 4,
    });
    expect(workbenchOwnSteps({ preset: "1:2", at: 1, steps: 0 }, 19, "1:2", 20)).toEqual({
      preset: "1:2",
      at: 19,
      steps: 0,
    });
    expect(workbenchOwnSteps({ preset: "1:2", at: 5, steps: 3 }, 6, "1:2", 1)).toEqual({
      preset: "1:2",
      at: 6,
      steps: 4,
    });
    expect(workbenchOwnSteps({ preset: "1:2", at: 5, steps: 3 }, 6, "1:2", "x")).toEqual({
      preset: "1:2",
      at: 6,
      steps: 4,
    });
    expect(workbenchOwnSteps({ preset: "1:2", at: 5.5, steps: 3 }, 6, "1:2", 20)).toEqual({
      preset: "1:2",
      at: 6,
      steps: 0,
    });
    expect(workbenchOwnSteps({ preset: "1:2", at: 5, steps: null }, 6, "1:2", 20)).toEqual({
      preset: "1:2",
      at: 6,
      steps: 0,
    });
  });

  it("offers undo and redo from readings or the local tracks", () => {
    expect(workbenchUndoRedo(true, false, null, null)).toEqual({ undo: true, redo: false });
    expect(workbenchUndoRedo(false, true, null, null)).toEqual({ undo: false, redo: true });
    expect(workbenchUndoRedo(undefined, undefined, undefined, undefined)).toEqual({ undo: true, redo: false });
    expect(workbenchUndoRedo(undefined, undefined, { steps: 0 }, { redo: true })).toEqual({
      undo: false,
      redo: true,
    });
    expect(workbenchUndoRedo(undefined, undefined, { steps: 2 }, { redo: false })).toEqual({
      undo: true,
      redo: false,
    });
  });

  it("tracks the redo top around the current undo position", () => {
    expect(workbenchRedo(undefined, "x", "1:2", false)).toEqual({
      preset: "1:2",
      at: null,
      top: null,
      redo: true,
    });
    expect(workbenchRedo({ preset: "1:2", at: 3, top: 5 }, 4, "", false)).toEqual({
      preset: "1:2",
      at: 4,
      top: 4,
      redo: false,
    });
    expect(workbenchRedo(undefined, 4, "1:2", false)).toEqual({
      preset: "1:2",
      at: 4,
      top: 4,
      redo: false,
    });
    expect(workbenchRedo({ preset: "2:3", at: 3, top: 5 }, 4, "1:2", false)).toEqual({
      preset: "1:2",
      at: 4,
      top: 4,
      redo: false,
    });
    expect(workbenchRedo({ preset: "1:2", at: 3, top: 5 }, 4, "1:2", false)).toEqual({
      preset: "1:2",
      at: 4,
      top: 4,
      redo: false,
    });
    expect(workbenchRedo({ preset: "1:2", at: 3, top: 5 }, 6, "1:2", false)).toEqual({
      preset: "1:2",
      at: 6,
      top: 6,
      redo: false,
    });
    expect(workbenchRedo({ preset: "1:2", at: 3, top: 5 }, 4, "1:2", true)).toEqual({
      preset: "1:2",
      at: 4,
      top: 5,
      redo: true,
    });
    expect(workbenchRedo({ preset: "1:2", at: 3, top: 5 }, 3, "1:2", false)).toEqual({
      preset: "1:2",
      at: 3,
      top: 5,
      redo: true,
    });
    expect(workbenchRedo({ preset: "1:2", at: 3, top: 5 }, 5, "1:2", false)).toEqual({
      preset: "1:2",
      at: 5,
      top: 5,
      redo: false,
    });
    expect(workbenchRedo({ preset: "1:2", at: 3, top: 5 }, 2, "1:2", false)).toEqual({
      preset: "1:2",
      at: 2,
      top: 5,
      redo: true,
    });
    expect(workbenchRedo({ preset: "1:2", at: 3 }, 4, "1:2", false)).toEqual({
      preset: "1:2",
      at: 4,
      top: 4,
      redo: false,
    });
  });
});

describe("optimistic pending changes", () => {
  it("returns reading blocks when there is no pending change", () => {
    const blocks = [block(0, "block1")];
    expect(workbenchPending(blocks, null, "nam")).toEqual({ blocks, settled: true });
    expect(workbenchPending(null, undefined, "nam")).toEqual({ blocks: [], settled: true });
    expect(workbenchPending(undefined, change({ action: "other" }), "nam")).toEqual({ blocks: [], settled: true });
  });

  it("shows a pending removal until the reading loses the block", () => {
    const blocks = [block(0, "block1"), block(1, "block1")];
    const pending = change({ action: "remove", dsp: 0, id: "block1" });
    expect(workbenchPending(blocks, pending, "nam")).toEqual({
      blocks: [block(1, "block1")],
      settled: false,
    });
    expect(workbenchPending([block(1, "block1")], pending, "nam").settled).toBe(true);
  });

  it("shows a pending add until a reading matches it", () => {
    const pending = change({ action: "add", place: 2, lane: 1, symbol: "amp" });
    const shown = workbenchPending([block(0, "block1")], pending, "nam");
    expect(shown).toEqual({
      blocks: [block(0, "block1"), { dsp: 0, id: "pending", model: "amp", position: 2, path: 1, enabled: true }],
      settled: false,
    });
    const settled = workbenchPending([block(0, "block2", { position: 2, path: 1, model: "amp" })], pending, "nam");
    expect(settled.settled).toBe(true);
    const nam = change({ action: "add", place: 0, lane: 0, slot: 7 });
    expect(workbenchPending([], nam, "nam")).toEqual({
      blocks: [{ dsp: 0, id: "pending", model: "nam", position: 0, path: 0, enabled: true, slot: 7 }],
      settled: false,
    });
    const filled = workbenchPending([block(0, "block1", { position: 2, path: 1, model: "other" })], pending, "nam");
    expect(filled.blocks).toEqual([{ dsp: 0, id: "block1", model: "amp", position: 2, path: 1, enabled: true }]);
  });

  it("shows a same-path move until the block arrives", () => {
    const pending = change({ action: "move", id: "block1", place: 2, lane: 0, to: 0 });
    const arrives = workbenchPending([block(0, "block1", { position: 0 })], pending, "nam");
    expect(arrives).toEqual({
      blocks: [block(0, "block1", { model: undefined, position: 2, path: 0 })],
      settled: false,
    });
    const atPlace = workbenchPending([block(0, "block1", { position: 2, path: 0 })], pending, "nam");
    expect(atPlace.settled).toBe(true);
    const other = workbenchPending(
      [block(0, "block1", { position: 0 }), block(0, "block2", { position: 2, path: 0, model: undefined })],
      pending,
      "nam",
    );
    expect(other.settled).toBe(true);
    const optimistic = workbenchPending(
      [],
      change({ action: "move", id: "gone", place: 3, lane: 1, to: 0, block: block(0, "gone", { model: "amp" }) }),
      "nam",
    );
    expect(optimistic).toEqual({
      blocks: [block(0, "gone", { model: "amp", position: 3, path: 1 })],
      settled: false,
    });
    expect(workbenchPending([], change({ action: "move", id: "gone", place: 3, lane: 1 }), "nam")).toEqual({
      blocks: [],
      settled: true,
    });
  });

  it("shows a cross-path move with a pending id until it arrives", () => {
    const blockInPath0 = block(0, "block1", { position: 1, model: "amp" });
    const pending = change({ action: "move", id: "block1", place: 2, lane: 0, to: 1 });
    const moved = workbenchPending([blockInPath0], pending, "nam");
    expect(moved).toEqual({
      blocks: [block(0, "pending", { model: "amp", position: 2, path: 0, dsp: 1 })],
      settled: false,
    });
    const arrivedSame = workbenchPending(
      [blockInPath0, block(1, "block2", { position: 2, path: 0, model: "amp" })],
      pending,
      "nam",
    );
    expect(arrivedSame.settled).toBe(false);
    const arrivedOther = workbenchPending(
      [{ ...blockInPath0, model: "other" }, block(1, "block2", { position: 2, path: 0, model: "amp" })],
      pending,
      "nam",
    );
    expect(arrivedOther.settled).toBe(false);
    const arrivedNoBlock = workbenchPending(
      [block(1, "block2", { position: 2, path: 0, model: "amp" })],
      { ...pending, block: block(0, "gone", { model: "amp" }) },
      "nam",
    );
    expect(arrivedNoBlock.settled).toBe(true);
    const replacement = workbenchPending(
      [blockInPath0, block(1, "block2", { position: 2, path: 0, model: "other" })],
      pending,
      "nam",
    );
    expect(replacement).toEqual({
      blocks: [block(0, "pending", { model: "amp", position: 2, path: 0, dsp: 1 })],
      settled: false,
    });
  });

  it("finds an added block only when its place, lane, model and slot match", () => {
    const added = change({ place: 1, lane: 0, symbol: "amp" });
    const blocks = [block(0, "block1", { position: 1, path: 0, model: "amp" })];
    expect(workbenchAdded(blocks, added, "nam")).toBe(blocks[0]);
    expect(workbenchAdded(null, added, "nam")).toBeNull();
    expect(workbenchAdded(blocks, null, "nam")).toBeNull();
    expect(workbenchAdded([{ ...blocks[0], model: "other" }], added, "nam")).toBeNull();
    expect(workbenchAdded([{ ...blocks[0], id: "pending" }], added, "nam")).toBeNull();
    expect(workbenchAdded([{ ...blocks[0], position: 2 }], added, "nam")).toBeNull();
    expect(workbenchAdded([{ ...blocks[0], path: 1 }], added, "nam")).toBeNull();
    expect(workbenchAdded([{ ...blocks[0], dsp: 1 }], added, "nam")).toBeNull();
    const withSlot = change({ place: 1, lane: 0, slot: 5 });
    expect(workbenchAdded(blocks, withSlot, "nam")).toBeNull();
    expect(workbenchAdded([{ ...blocks[0], model: "nam", slot: 5 }], withSlot, "nam")).toMatchObject({ slot: 5 });
    expect(workbenchAdded([{ ...blocks[0], model: "nam", slot: 6 }], withSlot, "nam")).toBeNull();
  });
});
