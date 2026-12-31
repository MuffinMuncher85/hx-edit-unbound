import { beforeEach, describe, expect, it } from "vitest";

import { MetronomeDirtyState, metronomeDirtyState } from "../../src/renderer/workbench/services/MetronomeDirtyState";
import { unsavedOf } from "../../src/renderer/workbench/services/PresetNavigationHelpers";

describe("metronome dirty state", () => {
  beforeEach(() => metronomeDirtyState.clear());

  it("keeps only the confirmed change's preset unsaved and clears it on that preset's save", () => {
    const dirty = new MetronomeDirtyState();
    dirty.markConfirmed("0:2");
    expect(dirty.isDirty("0:2")).toBe(true);
    expect(dirty.isDirty("0:3")).toBe(false);
    dirty.confirmSave("0:3");
    expect(dirty.isDirty("0:2")).toBe(true);
    dirty.confirmSave("0:2");
    expect(dirty.isDirty("0:2")).toBe(false);
  });

  it("makes the shared unsaved mark true without relying on an undo entry", () => {
    const state = { undoAt: 3 } as never;
    metronomeDirtyState.markConfirmed("0:2");
    expect(unsavedOf(state, "0:2", { key: "0:2", at: 3 })).toBe(true);
    expect(unsavedOf(state, "0:3", { key: "0:3", at: 3 })).toBe(false);
    metronomeDirtyState.confirmSave("0:2");
    expect(unsavedOf(state, "0:2", { key: "0:2", at: 3 })).toBe(false);
  });
});
