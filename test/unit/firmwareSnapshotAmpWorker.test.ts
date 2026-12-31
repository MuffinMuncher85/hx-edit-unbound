import { describe, expect, it } from "vitest";

import {
  SnapshotAmpWorker,
  type SnapshotAmpContext,
  type SnapshotAmpDevicePort,
} from "../../src/main/services/floor/SnapshotAmpWorker";
import type { SnapshotAmpExpectation, SnapshotAmpPlan } from "../../src/shared/types/snapshotAmps";

const EXPECTED: SnapshotAmpExpectation = {
  presetId: "0:1",
  loadContext: "live-1",
  startingSnapshotId: "0",
};

function plan(writes: readonly { snapshotId: string; ampNumber: number }[], confirmation = false): SnapshotAmpPlan {
  return {
    affectedSnapshots: writes.map((write) => write.snapshotId),
    writes: [...writes],
    requiresConfirmation: confirmation,
    restoreSnapshotId: "0",
  };
}

function port(
  options: { values?: Record<string, number>; unknown?: string; changedAfterWrite?: boolean; recall?: boolean } = {},
) {
  const values: Record<string, number> = { "0": 1, "1": 1, "2": 1, ...options.values };
  const calls: string[] = [];
  let context: SnapshotAmpContext = { presetId: "0:1", loadContext: "live-1", snapshotId: "0" };
  const device: SnapshotAmpDevicePort = {
    context: () => context,
    snapshotIds: () =>
      Object.keys(values)
        .map((key) => `s${key}`)
        .map((id) => id.slice(1)),
    readAmp: (snapshotId) => values[snapshotId] ?? null,
    writeAmp: (snapshotId, ampNumber) => {
      calls.push(snapshotId);
      if (options.unknown === snapshotId) return { ok: false, outcome: "unknown", detail: "The reply was lost." };
      values[snapshotId] = ampNumber;
      if (options.changedAfterWrite) context = { ...context, presetId: "0:2" };
      return { ok: true };
    },
    recall: (snapshotId) => {
      calls.push(`recall:${snapshotId}`);
      context = { ...context, snapshotId };
      return options.recall ?? true;
    },
  };
  return { device, values, calls };
}

describe("snapshot amp worker", () => {
  it("writes one snapshot, reads it back and records the value needed to put it back", () => {
    const fake = port({ values: { "1": 2 } });
    const result = new SnapshotAmpWorker().run(plan([{ snapshotId: "1", ampNumber: 3 }]), EXPECTED, true, fake.device);
    expect(result).toMatchObject({
      outcomes: [{ snapshotId: "1", ampNumber: 3, state: "confirmed", previousAmp: 2 }],
      restored: true,
      multiStep: false,
      canPutBack: false,
      putBack: [{ snapshotId: "1", ampNumber: 2 }],
    });
    expect(fake.calls).toEqual(["1", "recall:0"]);
  });

  it("refuses a multi-snapshot plan until the player confirms it and performs no writes", () => {
    const fake = port();
    const result = new SnapshotAmpWorker().run(
      plan(
        [
          { snapshotId: "1", ampNumber: 2 },
          { snapshotId: "2", ampNumber: 3 },
        ],
        true,
      ),
      EXPECTED,
      false,
      fake.device,
    );
    expect(result.outcomes.every((item) => item.state === "refused")).toBe(true);
    expect(fake.calls.filter((call) => !call.startsWith("recall:"))).toEqual([]);
    expect(fake.calls).toEqual([]);
  });

  it("stops remaining rows after an unknown write rather than continuing over an uncertain result", () => {
    const fake = port({ unknown: "2", values: { "3": 1 } });
    const result = new SnapshotAmpWorker().run(
      plan(
        [
          { snapshotId: "1", ampNumber: 4 },
          { snapshotId: "2", ampNumber: 4 },
          { snapshotId: "3", ampNumber: 4 },
        ],
        true,
      ),
      EXPECTED,
      true,
      fake.device,
    );
    expect(result.outcomes.map((item) => item.state)).toEqual(["confirmed", "unknown", "cancelled"]);
    expect(fake.calls.filter((call) => !call.startsWith("recall:"))).toEqual(["1", "2"]);
    expect(result.canPutBack).toBe(true);
    expect(result.putBack).toEqual([{ snapshotId: "1", ampNumber: 1 }]);
  });

  it("cancels remaining rows when the preset changes and reports a failed starting-snapshot restore", () => {
    const fake = port({ changedAfterWrite: true, recall: false });
    const result = new SnapshotAmpWorker().run(
      plan(
        [
          { snapshotId: "1", ampNumber: 4 },
          { snapshotId: "2", ampNumber: 4 },
        ],
        true,
      ),
      EXPECTED,
      true,
      fake.device,
    );
    expect(result.outcomes.map((item) => item.state)).toEqual(["confirmed", "cancelled"]);
    expect(result.restored).toBe(false);
  });

  it("refuses a missing target snapshot before writing", () => {
    const fake = port({ values: { "0": 1, "1": 1 } });
    const result = new SnapshotAmpWorker().run(plan([{ snapshotId: "7", ampNumber: 2 }]), EXPECTED, true, fake.device);
    expect(result.outcomes[0]).toMatchObject({ state: "refused" });
    expect(fake.calls.filter((call) => !call.startsWith("recall:"))).toEqual([]);
  });

  it("refuses a multi-snapshot job under Snapshot Edits Discard before writing", () => {
    const fake = port();
    const result = new SnapshotAmpWorker().run(
      plan(
        [
          { snapshotId: "1", ampNumber: 2 },
          { snapshotId: "2", ampNumber: 3 },
        ],
        true,
      ),
      { ...EXPECTED, snapshotEdits: "discard" },
      true,
      fake.device,
    );
    expect(result.outcomes.every((item) => item.state === "refused")).toBe(true);
    expect(fake.calls).toEqual([]);
  });

  it("reports ordered preparation, write and restore progress", () => {
    const fake = port();
    const progress: { phase: string; done: number; total: number; snapshotId?: string }[] = [];
    new SnapshotAmpWorker().run(
      plan(
        [
          { snapshotId: "1", ampNumber: 2 },
          { snapshotId: "2", ampNumber: 3 },
        ],
        true,
      ),
      EXPECTED,
      true,
      fake.device,
      undefined,
      (entry) => progress.push(entry),
    );
    expect(progress).toEqual([
      { phase: "preparing", done: 0, total: 2 },
      { phase: "writing", done: 1, total: 2, snapshotId: "1" },
      { phase: "writing", done: 2, total: 2, snapshotId: "2" },
      { phase: "restored", done: 2, total: 2 },
    ]);
  });
});
