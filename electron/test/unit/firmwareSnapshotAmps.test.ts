import { describe, expect, it } from "vitest";

import {
  ampChoicesForBlock,
  planCopySnapshotAmp,
  planDisableSnapshotAmps,
  planSingleSnapshotAmp,
} from "../../src/domain/backend/firmware/snapshotAmpPlan";

const candidates = [
  { assetId: "a", ampNumber: 1, label: "Local", version: "light16" as const, onFloor: false },
  { assetId: "b", ampNumber: 2, label: "On Floor", version: "light16" as const, onFloor: true },
  { assetId: "c", ampNumber: 3, label: "Lighter only", version: "light14" as const, onFloor: true },
  { assetId: "d", ampNumber: 4, label: "Full only", version: "full" as const, onFloor: true },
];

describe("snapshot amplifier planning", () => {
  it("filters by block compatibility and puts Floor-resident choices first", () => {
    expect(ampChoicesForBlock("HD2_AmpNAMLite16", candidates).map((candidate) => candidate.ampNumber)).toEqual([
      2, 3, 1,
    ]);
    expect(ampChoicesForBlock("HD2_AmpNAMLite14", candidates).map((candidate) => candidate.ampNumber)).toEqual([3]);
    expect(ampChoicesForBlock("HD2_AmpNAMA2Full", candidates).map((candidate) => candidate.ampNumber)).toEqual([4]);
  });

  it("plans a single change, a confirmed multi-snapshot copy and only needed off writes", () => {
    const current = [
      { snapshotId: "s1", snapshotName: "Clean", ampNumber: 1 },
      { snapshotId: "s2", snapshotName: "Solo", ampNumber: 2 },
    ];
    expect(planSingleSnapshotAmp("s1", "s2", 2, current).writes).toEqual([]);
    expect(planSingleSnapshotAmp("s1", "s2", 3, current).writes).toEqual([{ snapshotId: "s2", ampNumber: 3 }]);
    expect(planCopySnapshotAmp(["s1", "s2"], 1)).toMatchObject({ requiresConfirmation: true });
    expect(planDisableSnapshotAmps(1, "s2", current)).toEqual({
      affectedSnapshots: ["s2"],
      writes: [{ snapshotId: "s2", ampNumber: 1 }],
      requiresConfirmation: false,
      restoreSnapshotId: "s2",
    });
  });
});
