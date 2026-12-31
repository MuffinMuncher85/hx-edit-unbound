import { describe, expect, it } from "vitest";

import {
  CaptureVersionView,
  versionBlockerWords,
  versionDiscardWarning,
} from "../../src/renderer/workbench/services/CaptureVersionService";
import type { VersionChangePlan } from "../../src/shared/types/floorCaptureIdentity";

const plan: VersionChangePlan = {
  presetId: "0:1",
  blockId: "amp-1",
  currentVersion: "light16",
  targetVersion: "light14",
  currentSnapshot: "Clean",
  snapshots: [],
  modelControllers: [],
  blockers: [{ kind: "discard", snapshots: ["Clean", "Solo"] }],
  proposedFix: "Use Snapshot Edits Recall or keep one snapshot.",
  writesAllowed: false,
  expectedRevision: "rev-1",
  expectedLoadContext: "load-1",
};

describe("capture version review view", () => {
  it("turns blockers into words and surfaces a Snapshot Edits Discard warning", () => {
    expect(versionBlockerWords({ kind: "snapshot", snapshotName: "Solo", ampNumber: 2, version: "light14" })).toContain(
      "Solo",
    );
    expect(versionDiscardWarning(plan)).toContain("Discard");
    expect(versionDiscardWarning({ ...plan, blockers: [] })).toBeNull();
  });

  it("keeps Main's latest plan and result and clears both on close", () => {
    const view = new CaptureVersionView();
    expect(view.receive({ type: "versionChangePlan", plan })).toBe(true);
    expect(view.getSnapshot().plan).toBe(plan);
    const result = {
      outcomes: [],
      putBack: { version: "light16" as const, snapshots: [], controllers: [] },
      restored: true,
      multiStep: true,
      canPutBack: true,
      undoNotice: "multiple steps",
    };
    expect(view.receive({ type: "versionChange", result })).toBe(true);
    expect(view.getSnapshot().result?.canPutBack).toBe(true);
    view.close();
    expect(view.getSnapshot()).toEqual({ plan: null, result: null });
  });
});
