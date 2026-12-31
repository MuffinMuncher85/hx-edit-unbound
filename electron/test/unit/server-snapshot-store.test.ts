import { describe, expect, it } from "vitest";

import {
  emptySnapshot,
  reduceServerSnapshot,
  SERVER_FIELDS,
} from "../../src/renderer/workbench/services/ServerSnapshotStore";

describe("reduceServerSnapshot", () => {
  it("applies catalog, state and notices immutably", () => {
    const start = emptySnapshot(true);
    const withCatalog = reduceServerSnapshot(start, { type: "catalog", catalog: { nam: ["NAM"] } });
    const withState = reduceServerSnapshot(withCatalog, { type: "state", state: { blocks: [] } });
    const withNotice = reduceServerSnapshot(withState, { type: "notice", text: "Saved" });
    expect(start.catalog).toBeNull();
    expect(start.state).toBeNull();
    expect(withCatalog).not.toBe(start);
    expect(withState.notice).toBe("");
    expect(withNotice.catalog).toEqual({ nam: ["NAM"] });
    expect(withNotice.state).toEqual({ blocks: [] });
    expect(withNotice.notice).toBe("Saved");
    expect(withState.visible).toBe(true);
  });

  it("normalizes lists, costs, options and session trays", () => {
    const start = emptySnapshot(true);
    const pins = reduceServerSnapshot(start, { type: "pins", pins: ["0:1", 3, null] });
    const costs = reduceServerSnapshot(pins, { type: "dspCosts", costs: { amp: 20 } });
    const options = reduceServerSnapshot(costs, { type: "options", options: { layout: "stage" } });
    const shown = reduceServerSnapshot(options, { type: "shown", shown: false });
    const tray = reduceServerSnapshot(shown, { type: "session", kind: "tone", data: { trial: 2 } });
    const ended = reduceServerSnapshot(tray, { type: "session", kind: "toneEnded" });
    expect(pins.pins).toEqual(["0:1"]);
    expect(costs.dspCosts).toEqual({ amp: 20 });
    expect(options.options).toEqual({ layout: "stage" });
    expect(shown.visible).toBe(false);
    expect(tray.toneTray).toEqual({ trial: 2 });
    expect(ended.toneTray).toBeNull();
    expect(start.pins).toEqual([]);
  });

  it("keeps the same snapshot reference for malformed or unknown messages", () => {
    const start = emptySnapshot(true);
    expect(reduceServerSnapshot(start, null)).toBe(start);
    expect(reduceServerSnapshot(start, { type: "unknown" })).toBe(start);
    expect(reduceServerSnapshot(start, { type: "session", kind: "toolOpen" })).toBe(start);
    expect(reduceServerSnapshot(start, "nope")).toBe(start);
  });

  it("declares the server fields the reader adapter mirrors", () => {
    expect(SERVER_FIELDS).toContain("state");
    expect(SERVER_FIELDS).toContain("options");
    expect(emptySnapshot(false).visible).toBe(false);
  });
});

describe("state revision ordering", () => {
  it("ignores an older revision in the same epoch and accepts a newer epoch or state", () => {
    let snapshot = emptySnapshot(true);
    snapshot = reduceServerSnapshot(snapshot, {
      type: "state",
      state: { blocks: [], epoch: "live-1", revision: 3 },
    });
    const stale = { type: "state", state: { blocks: [], epoch: "live-1", revision: 2 } };
    expect(reduceServerSnapshot(snapshot, stale)).toBe(snapshot);
    snapshot = reduceServerSnapshot(snapshot, {
      type: "state",
      state: { blocks: [], epoch: "live-1", revision: 4 },
    });
    expect(snapshot.state?.revision).toBe(4);
    snapshot = reduceServerSnapshot(snapshot, {
      type: "state",
      state: { blocks: [], epoch: "live-2", revision: 1 },
    });
    expect(snapshot.state?.epoch).toBe("live-2");
    const demo = reduceServerSnapshot(snapshot, { type: "state", state: { blocks: [{ id: "plain" }] } });
    expect(demo.state?.blocks).toHaveLength(1);
  });
});
