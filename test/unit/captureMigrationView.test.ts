import { describe, expect, it } from "vitest";

import {
  CaptureMigrationViewStore,
  migrationHasWork,
  migrationSummary,
} from "../../src/renderer/workbench/services/CaptureMigrationService";

const job = {
  id: "job-1",
  connectionId: "c1",
  running: false,
  canResume: true,
  rows: [
    {
      captureId: "one",
      version: "original" as const,
      fromIrSlot: 1,
      toStoreNumber: 1,
      preflight: "planned" as const,
      state: "verified" as const,
      detail: "",
    },
    {
      captureId: "two",
      version: "original" as const,
      fromIrSlot: 2,
      toStoreNumber: 2,
      preflight: "planned" as const,
      state: "stopped" as const,
      detail: "",
    },
  ],
};

describe("capture migration renderer view", () => {
  it("accepts only Main's capture migration message and summarizes verified rows", () => {
    const store = new CaptureMigrationViewStore();
    expect(store.receive({ type: "notice", text: "not migration" })).toBe(false);
    expect(store.receive({ type: "captureMigration", job })).toBe(true);
    expect(store.getSnapshot().job).toEqual(job);
    expect(migrationSummary(job)).toBe("1 of 2 captures confirmed");
    expect(migrationHasWork(job)).toBe(true);
  });
});
