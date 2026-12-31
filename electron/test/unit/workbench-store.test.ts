import { describe, expect, it, vi } from "vitest";

import { createServerReader, createWorkbenchStore } from "../../src/renderer/workbench/store/workbenchStore";
import { selectOverlayOpen } from "../../src/renderer/workbench/store/overlaySlice";
import { createWorkbenchReceiver } from "../../src/renderer/workbench/WorkbenchMessages";
import type { WorkbenchMessageDeps } from "../../src/renderer/workbench/WorkbenchMessages";
import type { WorkbenchPickState } from "../../src/renderer/workbench/WorkbenchFacadeTypes";
import type { BoardModel } from "../../src/renderer/workbench/board-models";
import type { ChainService } from "../../src/renderer/workbench/services/ChainService";
import type { HistoryService } from "../../src/renderer/workbench/services/HistoryService";
import type { InspectorService } from "../../src/renderer/workbench/services/InspectorService";
import type { LayoutViewService } from "../../src/renderer/workbench/services/LayoutViewService";
import type { LevelsService } from "../../src/renderer/workbench/services/LevelsService";
import type { FloorLookService } from "../../src/renderer/workbench/services/FloorLookService";
import type { Tone3000Service } from "../../src/renderer/workbench/services/Tone3000Service";
import type { LibraryService } from "../../src/renderer/workbench/services/LibraryService";
import type { PresetNavigationService } from "../../src/renderer/workbench/services/PresetNavigationService";
import type { ServerMessage } from "../../src/shared/protocol/messages";
import type { Block } from "../../src/shared/types/preset";

const block: Block = { dsp: 0, id: "block1", model: "amp", path: 0, position: 0, enabled: true };

const board: BoardModel = {
  layout: "workbench",
  width: 800,
  sizes: { YA: 1, YB: 2, TILE_H: 3, TILE_TOP: 4, TILE_W: 5, TAG: 6 },
  nowKey: null,
  preview: null,
  stage: null,
  dsp: [null, null],
  pickingPlace: null,
  paths: [],
};

/** Creates a Workbench message receiver with stub services that record their calls. */
function receiverHarness() {
  const store = createWorkbenchStore({ visible: true });
  const invalidate = vi.fn();
  const publish = vi.fn();
  const handleState = vi.fn();
  const snapClear = vi.fn();
  const reconcile = vi.fn();
  const settleReplaced = vi.fn();
  const clearTransient = vi.fn();
  const settleUndo = vi.fn();
  const settleStep = vi.fn();
  const applyServerLayout = vi.fn();
  const drawRail = vi.fn();
  const toneGone = vi.fn();
  const resetOnPins = vi.fn();
  const pickBlock = vi.fn();
  const stickyNote = vi.fn();
  const render = vi.fn();
  const pick: WorkbenchPickState = { localPick: null, hxSelected: null, hxShown: null };
  const deps: WorkbenchMessageDeps = {
    store,
    chainService: { invalidate, publish, addFollow: null } as unknown as ChainService,
    inspectorService: {
      snapHeld: { clear: snapClear },
      reconcile,
      settleReplaced,
      clearTransient,
    } as unknown as InspectorService,
    historyService: { settleUndo, settleStep } as unknown as HistoryService,
    layoutService: { applyServerLayout, drawRail, toneGone } as unknown as LayoutViewService,
    levelsService: {} as LevelsService,
    lookService: {} as FloorLookService,
    toneService: {} as Tone3000Service,
    libraryService: {} as LibraryService,
    presetService: { handleState, resetOnPins } as unknown as PresetNavigationService,
    pick,
    pickBlock,
    stickyNote,
    render,
  };
  return { store, deps, receive: createWorkbenchReceiver(deps), invalidate, handleState, render, pick };
}

describe("createWorkbenchStore", () => {
  it("starts with empty typed slices and an isolated server snapshot", () => {
    const store = createWorkbenchStore({ visible: true });
    const state = store.getState();
    expect(state.server.catalog).toBeNull();
    expect(state.server.visible).toBe(true);
    expect(state.board).toBeNull();
    expect(state.libraryDrag).toBeNull();
    expect(state.inspector).toBeNull();
    expect(state.view).toBeNull();
    expect(state.presetBar).toBeNull();
    expect(state.presetListOpen).toBe(false);
    expect(state.lookView).toBeNull();
    expect(state.levelsView).toBeNull();
    expect(state.libraryView).toBeNull();
    expect(state.toneView).toBeNull();
    expect(state.toast).toBe("");
    expect(state.tunerOpen).toBe(false);
    expect(createWorkbenchStore().getState().server.visible).toBe(true);
  });

  it("applies server messages immutably and only notifies on change", () => {
    const store = createWorkbenchStore({ visible: true });
    const listener = vi.fn();
    store.subscribe(listener);
    const start = store.getState().server;
    expect(store.getState().applyServerMessage(null)).toBe(start);
    expect(store.getState().applyServerMessage({ type: "unknown" })).toBe(start);
    expect(listener).not.toHaveBeenCalled();

    const stateMessage = {
      type: "state",
      state: { blocks: [block], selected: { dsp: 0, id: "block1" }, values: { gain: 1 }, assign: null },
    };
    const next = store.getState().applyServerMessage(stateMessage);
    expect(next).not.toBe(start);
    expect(next.state).toEqual(stateMessage.state);
    expect(start.state).toBeNull();
    expect(store.getState().server).toBe(next);
    expect(listener).toHaveBeenCalledTimes(1);

    const catalog = { nam: ["NAM"] };
    store.getState().applyServerMessage({ type: "catalog", catalog });
    store.getState().applyServerMessage({ type: "dsp", dsp: { 0: { used: 10 } } });
    store.getState().applyServerMessage({ type: "dspCosts", costs: { amp: 20 } });
    store.getState().applyServerMessage({ type: "notice", text: "Saved" });
    store.getState().applyServerMessage({ type: "options", options: { layout: "stage" } });
    store.getState().applyServerMessage({ type: "pins", pins: ["0:1", 4] });
    store.getState().applyServerMessage({ type: "shown", shown: false });
    store.getState().applyServerMessage({ type: "session", kind: "tone", data: { trial: 2 } });
    store.getState().applyServerMessage({ type: "session", kind: "toneEnded" });
    const server = store.getState().server;
    expect(server.catalog).toEqual(catalog);
    expect(server.dspCosts).toEqual({ amp: 20 });
    expect(server.notice).toBe("Saved");
    expect(server.options).toEqual({ layout: "stage" });
    expect(server.pins).toEqual(["0:1"]);
    expect(server.visible).toBe(false);
    expect(server.toneTray).toBeNull();
    expect(listener).toHaveBeenCalledTimes(10);
  });

  it("applies and restores optimistic picks without mutating prior state", () => {
    const store = createWorkbenchStore({ visible: true });
    store.getState().applyServerMessage({
      type: "state",
      state: { blocks: [block], selected: { dsp: 0, id: "block1" }, values: { gain: 1 }, assign: { cc: 3 } },
    });
    const before = store.getState().server.state;
    store.getState().applyOptimisticPick({ dsp: 0, id: "block2" });
    const after = store.getState().server.state;
    expect(after).not.toBe(before);
    expect(after?.selected).toEqual({ dsp: 0, id: "block2" });
    expect(after?.values).toEqual({});
    expect(after?.assign).toBeNull();
    expect(before?.selected).toEqual({ dsp: 0, id: "block1" });
    expect(before?.values).toEqual({ gain: 1 });

    store
      .getState()
      .restoreOptimisticPick({ selected: before?.selected, values: before?.values, assign: before?.assign });
    const restored = store.getState().server.state;
    expect(restored).not.toBe(after);
    expect(restored?.selected).toEqual({ dsp: 0, id: "block1" });
    expect(restored?.values).toEqual({ gain: 1 });
    expect(restored?.assign).toEqual({ cc: 3 });
    expect(after?.selected).toEqual({ dsp: 0, id: "block2" });
  });

  it("ignores optimistic pick actions while no preset state exists", () => {
    const store = createWorkbenchStore({ visible: true });
    const before = store.getState().server;
    const listener = vi.fn();
    store.subscribe(listener);
    store.getState().applyOptimisticPick({ dsp: 0, id: "block1" });
    store.getState().restoreOptimisticPick({ selected: null });
    expect(store.getState().server).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it("exposes a live read-only server reader", () => {
    const store = createWorkbenchStore({ visible: true });
    const reader = createServerReader(store);
    expect(reader.catalog).toBeNull();
    expect(reader.visible).toBe(true);
    store.getState().applyServerMessage({ type: "catalog", catalog: { nam: ["NAM"] } });
    store.getState().applyServerMessage({ type: "pins", pins: ["0:1"] });
    expect(reader.catalog).toEqual({ nam: ["NAM"] });
    expect(reader.pins).toEqual(["0:1"]);
  });

  it("updates typed slices and keeps overlay guards", () => {
    const store = createWorkbenchStore({ visible: true });
    store.getState().setBoard(board);
    store.getState().setLibraryDrag({ which: "captures", allowed: [0, 1], x: 1, y: 2 });
    store.getState().setInspector(null);
    store.getState().setView({ layout: "workbench", full: "look" });
    store.getState().setPresetListOpen(true);
    store.getState().setToneOpenError("nope");
    expect(store.getState().board).toBe(board);
    expect(store.getState().libraryDrag).toMatchObject({ which: "captures", x: 1 });
    expect(store.getState().view).toEqual({ layout: "workbench", full: "look" });
    expect(store.getState().presetListOpen).toBe(true);
    expect(store.getState().toneOpenError).toBe("nope");

    store.getState().setConfirm({ id: 1, message: "Sure?", okLabel: "OK", withInput: false, initial: "" });
    expect(selectOverlayOpen(store.getState())).toBe(true);
    store.getState().showToast("Saved");
    expect(store.getState().toast).toBe("Saved");
    expect(store.getState().toastId).toBe(1);
    expect(store.getState().confirm).toBeNull();
    expect(selectOverlayOpen(store.getState())).toBe(false);

    const listener = vi.fn();
    store.subscribe(listener);
    store.getState().clearToast();
    expect(store.getState().toast).toBe("");
    const count = listener.mock.calls.length;
    store.getState().clearToast();
    expect(listener.mock.calls.length).toBe(count);

    store.getState().toggleTuner();
    expect(store.getState().tunerOpen).toBe(true);
    store.getState().toggleTuner();
    expect(store.getState().tunerOpen).toBe(false);
    store.getState().setSticky("Hold on");
    expect(selectOverlayOpen(store.getState())).toBe(true);
  });

  it("keeps independent store instances isolated", async () => {
    const first = createWorkbenchStore({ visible: true });
    const second = createWorkbenchStore({ visible: false });
    first.getState().setBoard(board);
    first.getState().applyServerMessage({ type: "catalog", catalog: { nam: ["NAM"] } });
    first.getState().showToast("Only here");
    expect(second.getState().board).toBeNull();
    expect(second.getState().server.catalog).toBeNull();
    expect(second.getState().toast).toBe("");
    expect(second.getState().server.visible).toBe(false);

    const [left, right] = await Promise.all([
      Promise.resolve(createWorkbenchStore({ visible: true })),
      Promise.resolve(createWorkbenchStore({ visible: true })),
    ]);
    left
      .getState()
      .setTransport({ undoDisabled: false, redoDisabled: true, undoBusy: false, redoBusy: false, tempo: "120" });
    expect(right.getState().transport).toBeNull();
  });
});

describe("WorkbenchMessages single-path ingestion", () => {
  it("applies each host message once and keeps prior snapshots immutable", () => {
    const { store, receive, invalidate, handleState, render } = receiverHarness();
    receive({ type: "catalog", catalog: { nam: ["NAM"] } } as unknown as ServerMessage);
    receive({
      type: "state",
      state: { blocks: [block], selected: { dsp: 0, id: "block1" } },
    } as unknown as ServerMessage);
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(handleState).toHaveBeenCalledWith("", "");
    const applied = store.getState().server.state;
    expect(applied?.selected).toEqual({ dsp: 0, id: "block1" });

    const current = store.getState();
    const spy = vi.spyOn(current, "applyServerMessage");
    receive({ type: "dspCosts", costs: { amp: 20 } } as unknown as ServerMessage);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(store.getState().server.dspCosts).toEqual({ amp: 20 });
    expect(store.getState().server.state).toBe(applied);
    expect(render).toHaveBeenCalled();
  });

  it("shows a notice through showToast and ignores malformed messages", () => {
    const { store, receive } = receiverHarness();
    receive(null as unknown as ServerMessage);
    receive({ type: "unknown" } as unknown as ServerMessage);
    expect(store.getState().toast).toBe("");
    expect(store.getState().server.notice).toBe("");

    receive({ type: "notice", text: "Saved" } as unknown as ServerMessage);
    expect(store.getState().server.notice).toBe("Saved");
    expect(store.getState().toast).toBe("Saved");
    expect(store.getState().toastId).toBe(1);
    expect(store.getState().confirm).toBeNull();
  });

  it("clears an optimistic pick when the host confirms a different selection", () => {
    const { store, deps, receive, pick } = receiverHarness();
    store.getState().applyServerMessage({
      type: "state",
      state: { blocks: [block], selected: { dsp: 0, id: "block1" }, values: { gain: 1 }, assign: null },
    });
    pick.localPick = { dsp: 0, id: "block1", from: [], until: Date.now() + 5000 };
    pick.hxSelected = { dsp: 0, id: "block1" };
    receive({
      type: "state",
      state: { blocks: [block], selected: { dsp: 0, id: "block1" }, values: { gain: 2 }, assign: null },
    } as unknown as ServerMessage);
    expect(store.getState().server.state?.values).toEqual({ gain: 2 });
    expect(deps.presetService.handleState).toHaveBeenCalled();
  });
});
