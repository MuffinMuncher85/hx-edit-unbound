import { describe, expect, it, vi } from "vitest";

import { HistoryService, type HistoryServiceDeps } from "../../src/renderer/workbench/services/HistoryService";
import type { Block } from "../../src/shared/types/preset";
import { viewFacts } from "./fixtures/workbenchView";

function harness(currentNow = 1000) {
  const { facts, server } = viewFacts({
    blocks: [{ dsp: 0, id: "block1", model: "amp", path: 0, position: 0, enabled: true, drive: 0.5 }],
    selected: { dsp: 0, id: "block1" },
  });
  const deps: HistoryServiceDeps = {
    server,
    ask: vi.fn(),
    render: vi.fn(),
    clearHeld: vi.fn(),
    clearSnapHeld: vi.fn(),
    onUndoApplied: vi.fn(),
    now: () => now,
  };
  let now = currentNow;
  const service = new HistoryService(deps);
  const state = server.state!;
  const block = state.blocks[0] as Block;
  return {
    deps,
    service,
    server,
    state,
    block,
    facts,
    setNow: (value: number) => {
      now = value;
    },
  };
}

describe("HistoryService", () => {
  it("records a step and applies the previous values on Undo", () => {
    const h = harness();
    h.state.undoAt = 5;
    h.service.noteStep(h.block, { drive: 0.2 }, { drive: 0.5 });
    h.service.settleStep();
    h.service.undo("undo");
    expect(h.block.drive).toBe(0.2);
    expect(h.state.redo).toBe(true);
    expect(h.state.values).toEqual({});
    expect(h.deps.clearHeld).toHaveBeenCalledTimes(1);
    expect(h.deps.clearSnapHeld).toHaveBeenCalledTimes(1);
    expect(h.deps.onUndoApplied).toHaveBeenCalledTimes(1);
    expect(h.deps.ask).toHaveBeenCalledWith("undo");
    expect(h.deps.render).toHaveBeenCalledTimes(1);
    expect(h.service.isBusy("undo")).toBe(true);
    expect(h.service.isBusy("redo")).toBe(false);
  });

  it("does not apply an Undo step that no longer matches the reading", () => {
    const h = harness();
    h.state.undoAt = 5;
    h.service.noteStep(h.block, { drive: 0.2 }, { drive: 0.9 });
    h.service.settleStep();
    h.service.undo("undo");
    expect(h.block.drive).toBe(0.5);
    expect(h.deps.onUndoApplied).not.toHaveBeenCalled();
    expect(h.deps.ask).toHaveBeenCalledWith("undo");
    expect(h.deps.render).toHaveBeenCalledTimes(1);
  });

  it("forgets a step after its window, a block change or a missing block", () => {
    const expired = harness(1000);
    expired.state.undoAt = 5;
    expired.service.noteStep(expired.block, { drive: 0.2 }, { drive: 0.9 });
    expired.setNow(5001);
    expired.service.settleStep();
    expired.service.undo("undo");
    expect(expired.block.drive).toBe(0.5);

    const changed = harness();
    changed.state.undoAt = 5;
    changed.service.noteStep(changed.block, { drive: 0.2 }, { drive: 0.5 });
    changed.service.settleStep();
    changed.state.undoAt = 6;
    changed.service.settleStep();
    changed.service.undo("undo");
    expect(changed.block.drive).toBe(0.5);

    const missing = harness();
    missing.state.undoAt = 5;
    missing.service.noteStep(missing.block, { drive: 0.2 }, { drive: 0.5 });
    missing.service.settleStep();
    missing.state.blocks = [];
    missing.service.settleStep();
    missing.service.undo("undo");
    expect(missing.deps.onUndoApplied).not.toHaveBeenCalled();
  });

  it("settles a step when the values already match but not before", () => {
    const h = harness();
    h.state.undoAt = 5;
    h.service.noteStep(h.block, { drive: 0.2 }, { drive: 0.5 });
    h.service.settleStep();
    h.service.undo("undo");
    expect(h.block.drive).toBe(0.2);
    const late = harness(1000);
    late.state.undoAt = 5;
    late.service.noteStep(late.block, { drive: 0.2 }, { drive: 0.9 });
    late.setNow(5001);
    late.service.settleStep();
    late.state.undoAt = 6;
    late.service.settleStep();
    late.service.undo("undo");
    expect(late.deps.onUndoApplied).not.toHaveBeenCalled();
  });

  it("handles a missing server state and a missing catalog", () => {
    const noState = harness();
    noState.server.state = null;
    noState.service.noteStep(noState.block, { drive: 0.2 }, { drive: 0.5 });
    noState.service.settleStep();
    noState.service.undo("undo");
    expect(noState.deps.ask).toHaveBeenCalledWith("undo");
    expect(noState.deps.render).not.toHaveBeenCalled();
    const noCatalog = harness();
    noCatalog.state.undoAt = 5;
    noCatalog.service.noteStep(noCatalog.block, { drive: 0.2 }, { drive: 0.5 });
    noCatalog.service.settleStep();
    noCatalog.server.catalog = null;
    noCatalog.service.undo("undo");
    expect(noCatalog.deps.onUndoApplied).toHaveBeenCalledTimes(1);
    expect(noCatalog.deps.render).not.toHaveBeenCalled();
    const noStep = harness();
    noStep.service.undo("undo");
    expect(noStep.deps.onUndoApplied).not.toHaveBeenCalled();
  });

  it("asks for redo without applying the last step", () => {
    const h = harness();
    h.state.undoAt = 5;
    h.service.noteStep(h.block, { drive: 0.2 }, { drive: 0.5 });
    h.service.settleStep();
    h.service.undo("redo");
    expect(h.block.drive).toBe(0.5);
    expect(h.deps.ask).toHaveBeenCalledWith("redo");
    expect(h.deps.render).toHaveBeenCalledTimes(1);
    expect(h.deps.onUndoApplied).not.toHaveBeenCalled();
    h.service.undo("save");
    expect(h.deps.ask).toHaveBeenLastCalledWith("save");
    expect(h.deps.render).toHaveBeenCalledTimes(2);
  });

  it("settles the busy and shown feedback after an Undo", () => {
    const h = harness();
    h.state.undoAt = 5;
    h.service.noteStep(h.block, { drive: 0.2 }, { drive: 0.5 });
    h.service.settleStep();
    h.service.undo("undo");
    expect(h.service.isBusy("undo")).toBe(true);
    h.service.settleUndo();
    expect(h.service.isBusy("undo")).toBe(true);
    expect(h.block.drive).toBe(0.2);
    h.block.drive = 0.9;
    h.service.settleUndo();
    expect(h.block.drive).toBe(0.2);
    expect(h.state.redo).toBe(true);
    h.block.drive = 0.8;
    h.state.undoAt = 6;
    h.service.settleUndo();
    expect(h.block.drive).toBe(0.8);
    expect(h.service.isBusy("undo")).toBe(false);
  });

  it("clears the Undo feedback on a timeout and with no state", () => {
    const timed = harness();
    timed.state.undoAt = 5;
    timed.service.noteStep(timed.block, { drive: 0.2 }, { drive: 0.5 });
    timed.service.settleStep();
    timed.service.undo("undo");
    timed.setNow(4001);
    timed.block.drive = 0.8;
    timed.service.settleUndo();
    expect(timed.block.drive).toBe(0.8);
    expect(timed.service.isBusy("undo")).toBe(false);
    const noState = harness();
    noState.service.undo("undo");
    expect(noState.service.isBusy("undo")).toBe(true);
    noState.server.state = null;
    noState.service.settleUndo();
    expect(noState.service.isBusy("undo")).toBe(false);
    const noStep = harness();
    noStep.service.settleUndo();
    expect(noStep.deps.ask).not.toHaveBeenCalled();
  });

  it("tracks undo and redo availability through its own step and redo tracks", () => {
    const h = harness(5000);
    h.state.undoAt = 5;
    h.state.undoSize = 16;
    h.service.update(h.state);
    expect(h.service.offers({})).toEqual({ undo: false, redo: false });
    h.state.undoAt = 6;
    h.service.update(h.state);
    expect(h.service.offers({})).toEqual({ undo: true, redo: false });
    h.state.undoAt = 5;
    h.service.update(h.state);
    expect(h.service.offers({})).toEqual({ undo: false, redo: true });
    h.service.undo("redo");
    h.state.undoAt = 6;
    h.service.update(h.state);
    expect(h.service.offers({})).toEqual({ undo: true, redo: false });
    h.state.undoAt = 5;
    h.service.update(h.state);
    expect(h.service.offers({})).toEqual({ undo: false, redo: true });
    expect(h.service.offers({ undo: true, redo: true })).toEqual({ undo: true, redo: true });
    expect(h.service.offers({ undo: false, redo: false })).toEqual({ undo: false, redo: false });
  });

  it("tracks a new preset's steps independently", () => {
    const h = harness(5000);
    h.state.undoAt = 5;
    h.service.update(h.state);
    expect(h.service.offers({})).toEqual({ undo: false, redo: false });
    h.state.preset = { setlist: 0, number: 2, name: "Other" };
    h.state.undoAt = 5;
    h.service.update(h.state);
    expect(h.service.offers({})).toEqual({ undo: false, redo: false });
    h.state.undoAt = 6;
    h.service.update(h.state);
    expect(h.service.offers({})).toEqual({ undo: true, redo: false });
    h.state.preset = null;
    h.state.undoAt = 7;
    h.state.undoSize = undefined as never;
    h.service.update(h.state);
    expect(h.service.offers({})).toEqual({ undo: true, redo: false });
  });
});
