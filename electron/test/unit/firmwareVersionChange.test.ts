import { describe, expect, it } from "vitest";

import { buildVersionChangePlan, versionPlanStillCurrent } from "../../src/domain/backend/firmware/versionChangePlan";

const base = {
  presetId: "preset",
  blockId: "block-1",
  currentVersion: "light16" as const,
  targetVersion: "light14" as const,
  currentSnapshot: "Solo",
  snapshotEdits: "recall" as const,
  expectedRevision: "rev-1",
  expectedLoadContext: "load-1",
};

describe("version change preflight", () => {
  it("names every snapshot that lacks the target version and permits no write", () => {
    const plan = buildVersionChangePlan({
      ...base,
      snapshots: [
        {
          snapshotId: "s1",
          snapshotName: "Clean",
          effectiveAmpNumber: 1,
          targetVersionAvailable: true,
          needsWrite: true,
        },
        {
          snapshotId: "s2",
          snapshotName: "Solo",
          effectiveAmpNumber: 2,
          targetVersionAvailable: false,
          needsWrite: false,
        },
      ],
      controllers: [],
    });
    expect(plan.writesAllowed).toBe(false);
    expect(plan.blockers).toContainEqual({ kind: "snapshot", snapshotName: "Solo", ampNumber: 2, version: "light14" });
  });

  it("checks controller uses and blocks unsafe multi-snapshot changes under Discard", () => {
    const plan = buildVersionChangePlan({
      ...base,
      snapshotEdits: "discard",
      snapshots: [
        {
          snapshotId: "s1",
          snapshotName: "Clean",
          effectiveAmpNumber: 1,
          targetVersionAvailable: true,
          needsWrite: true,
        },
        {
          snapshotId: "s2",
          snapshotName: "Solo",
          effectiveAmpNumber: 2,
          targetVersionAvailable: true,
          needsWrite: true,
        },
      ],
      controllers: [{ kind: "exp-1", targetVersionAvailable: false }],
    });
    expect(plan.blockers.some((blocker) => blocker.kind === "controller")).toBe(true);
    expect(plan.blockers.some((blocker) => blocker.kind === "discard")).toBe(true);
  });

  it("allows a valid plan only while revision and load context still match", () => {
    const plan = buildVersionChangePlan({
      ...base,
      snapshots: [
        {
          snapshotId: "s1",
          snapshotName: "Clean",
          effectiveAmpNumber: 1,
          targetVersionAvailable: true,
          needsWrite: true,
        },
      ],
      controllers: [],
    });
    expect(plan.writesAllowed).toBe(true);
    expect(versionPlanStillCurrent(plan, "rev-1", "load-1")).toBe(true);
    expect(versionPlanStillCurrent(plan, "rev-2", "load-1")).toBe(false);
  });

  it("refuses a Full version change while snapshots use different amps", () => {
    const plan = buildVersionChangePlan({
      ...base,
      targetVersion: "full",
      snapshots: [
        {
          snapshotId: "s1",
          snapshotName: "Clean",
          effectiveAmpNumber: 1,
          targetVersionAvailable: true,
          needsWrite: false,
        },
        {
          snapshotId: "s2",
          snapshotName: "Solo",
          effectiveAmpNumber: 2,
          targetVersionAvailable: true,
          needsWrite: false,
        },
      ],
      controllers: [],
    });
    expect(plan.blockers.some((blocker) => blocker.kind === "full-single-amp")).toBe(true);
  });

  it("names a missing installed version and refuses the write before changing a block", () => {
    const plan = buildVersionChangePlan({
      ...base,
      installedVersions: ["original", "light16"],
      snapshots: [
        {
          snapshotId: "s1",
          snapshotName: "Clean",
          effectiveAmpNumber: 1,
          targetVersionAvailable: true,
          needsWrite: true,
        },
      ],
      controllers: [],
    });
    expect(plan.writesAllowed).toBe(false);
    expect(plan.blockers).toContainEqual({ kind: "missing-version", version: "light14" });
  });
});
