import { describe, expect, it, vi } from "vitest";

import { createFocusStore } from "../../src/renderer/focus/store/focusStore";
import type { FocusPresetState } from "../../src/renderer/focus/models";

const state: FocusPresetState = {
  blocks: [{ dsp: 0, id: "block1", model: "amp", path: 0, position: 0, enabled: true }],
  selected: { dsp: 0, id: "block1" },
};

describe("createFocusStore", () => {
  it("starts with empty server and UI slices", () => {
    const store = createFocusStore({ visible: true });
    const value = store.getState();
    expect(value.catalog).toBeNull();
    expect(value.state).toBeNull();
    expect(value.dsp).toBeNull();
    expect(value.look).toBeNull();
    expect(value.floor).toBeNull();
    expect(value.visible).toBe(true);
    expect(value.picking).toBeNull();
    expect(value.pickedKind).toBe("");
    expect(value.pickerQuery).toBe("");
    expect(value.lookOpen).toBe(false);
    expect(value.lookTab).toBe("block");
    expect(value.lookPart).toBe("scene");
    expect(value.lookKind).toBeNull();
    expect(value.lookFind).toBe("");
    expect(value.floorPreview).toBe(true);
    expect(value.toast).toBe("");
    expect(value.toastId).toBe(0);
    expect(createFocusStore().getState().visible).toBe(true);
  });

  it("applies catalog, state, dsp, look, floor and notice messages immutably", () => {
    const store = createFocusStore({ visible: true });
    const listener = vi.fn();
    store.subscribe(listener);
    const catalog = { nam: ["NAM"], models: {} };
    store.getState().applyFocusMessage({ type: "catalog", catalog });
    store.getState().applyFocusMessage({ type: "state", state });
    store.getState().applyFocusMessage({ type: "dsp", dsp: [{ used: 10, budget: 50 }] });
    store.getState().applyFocusMessage({ type: "look", look: { presets: {} } });
    store.getState().applyFocusMessage({ type: "floor", floor: { active: true } });
    store.getState().applyFocusMessage({ type: "notice", text: "Notice" });
    const value = store.getState();
    expect(value.catalog).toEqual(catalog);
    expect(value.state).toBe(state);
    expect(value.dsp).toEqual([{ used: 10, budget: 50 }]);
    expect(value.look).toEqual({ presets: {} });
    expect(value.floor).toEqual({ active: true });
    expect(value.toast).toBe("Notice");
    expect(value.toastId).toBe(1);
    expect(listener).toHaveBeenCalledTimes(6);
  });

  it("treats null, malformed and unknown messages as no-ops", () => {
    const store = createFocusStore({ visible: true });
    const listener = vi.fn();
    store.subscribe(listener);
    const before = store.getState();
    store.getState().applyFocusMessage(null);
    store.getState().applyFocusMessage("nope");
    store.getState().applyFocusMessage({ type: "unknown" });
    store.getState().applyFocusMessage({ type: "session", kind: "toolOpen" });
    expect(store.getState()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it("clears pickers, look and toast when the window is hidden", () => {
    const store = createFocusStore({ visible: true });
    store.getState().openPicker("amp", "Amp");
    store.getState().openLook("block");
    store.getState().showToast("Toast");
    store.getState().applyFocusMessage({ type: "shown", shown: false });
    const hidden = store.getState();
    expect(hidden.visible).toBe(false);
    expect(hidden.picking).toBeNull();
    expect(hidden.lookOpen).toBe(false);
    expect(hidden.toast).toBe("");
    expect(hidden.toastId).toBe(2);

    store.getState().applyFocusMessage({ type: "shown", shown: true });
    expect(store.getState().visible).toBe(true);
  });

  it("runs the picker and look state transitions with no-op guards", () => {
    const store = createFocusStore({ visible: true });
    const listener = vi.fn();
    store.subscribe(listener);
    store.getState().closePicker();
    store.getState().closeLook();
    store.getState().clearToast();
    expect(listener).not.toHaveBeenCalled();

    store.getState().openPicker("amp", "Amp");
    expect(store.getState().picking).toBe("amp");
    expect(store.getState().pickedKind).toBe("Amp");
    store.getState().setPickerQuery("delay");
    expect(store.getState().pickerQuery).toBe("delay");
    store.getState().setPickerKind("Delay");
    expect(store.getState().pickedKind).toBe("Delay");
    expect(store.getState().pickerQuery).toBe("");
    store.getState().closePicker();
    expect(store.getState().picking).toBeNull();

    store.getState().openLook("block");
    expect(store.getState().lookOpen).toBe(true);
    expect(store.getState().lookTab).toBe("block");
    expect(store.getState().lookPart).toBe("scene");
    store.getState().setLookFind("studio");
    expect(store.getState().lookFind).toBe("studio");
    store.getState().setLookKind("amp");
    expect(store.getState().lookKind).toBe("amp");
    store.getState().setLookTab("preset");
    expect(store.getState().lookTab).toBe("preset");
    expect(store.getState().lookKind).toBeNull();
    store.getState().setLookPart("picture");
    expect(store.getState().lookPart).toBe("picture");
    store.getState().setLookKind("amp");
    store.getState().setLookKind(null);
    expect(store.getState().lookKind).toBeNull();
    store.getState().closeLook();
    expect(store.getState().lookOpen).toBe(false);

    store.getState().setFloorPreview(false);
    expect(store.getState().floorPreview).toBe(false);
    store.getState().showToast("Hi");
    expect(store.getState().toast).toBe("Hi");
    expect(store.getState().toastId).toBe(1);
    store.getState().clearToast();
    expect(store.getState().toast).toBe("");
    const calls = listener.mock.calls.length;
    store.getState().clearToast();
    expect(listener.mock.calls.length).toBe(calls);
  });

  it("keeps independent focus store instances isolated", () => {
    const first = createFocusStore({ visible: true });
    const second = createFocusStore({ visible: true });
    first.getState().applyFocusMessage({ type: "catalog", catalog: { nam: ["NAM"] } });
    first.getState().openPicker("amp", "Amp");
    first.getState().showToast("Only here");
    expect(second.getState().catalog).toBeNull();
    expect(second.getState().picking).toBeNull();
    expect(second.getState().toast).toBe("");
  });
});

describe("focus state revision ordering", () => {
  it("ignores an older revision in the same epoch", () => {
    const store = createFocusStore({ visible: true });
    const newest: FocusPresetState = { ...state, epoch: "live-1", revision: 5 };
    store.getState().applyFocusMessage({ type: "state", state: newest });
    const stale: FocusPresetState = { ...state, epoch: "live-1", revision: 4 };
    store.getState().applyFocusMessage({ type: "state", state: stale });
    expect(store.getState().state?.revision).toBe(5);
    store.getState().applyFocusMessage({ type: "state", state: { ...state, epoch: "live-2", revision: 1 } });
    expect(store.getState().state?.epoch).toBe("live-2");
  });
});
