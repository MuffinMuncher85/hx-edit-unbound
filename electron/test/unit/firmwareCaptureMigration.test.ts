import { describe, expect, it } from "vitest";

import { migrationVerified, planCaptureMigration } from "../../src/domain/backend/firmware/captureMigration";
import type { StoreEntry } from "../../src/shared/types/floorCapture";
import { profileState } from "../fixtures/floor-firmware/FloorSimulator";

describe("capture migration planning", () => {
  it("plans the same number and verifies only the same identity", () => {
    const plan = planCaptureMigration({
      jobId: "job",
      state: profileState("all-kinds-store"),
      entries: [],
      candidates: [{ captureId: "amp-1", version: "original", fromIrSlot: 6, identity: "sha-1" }],
    });
    const row = plan.rows[0];
    expect(row?.preflight).toBe("planned");
    expect(row?.toStoreNumber).toBe(6);
    if (!row) return;
    expect(migrationVerified(row, [{ number: 6, kind: "original", name: "Amp", identity: "sha-1" }], "sha-1")).toBe(
      true,
    );
    expect(migrationVerified(row, [{ number: 6, kind: "original", name: "Amp", identity: "other" }], "sha-1")).toBe(
      false,
    );
  });

  it("blocks Full movement, unreadable state, existing conflicts and duplicates", () => {
    const full = planCaptureMigration({
      jobId: "job",
      state: profileState("all-kinds-store"),
      entries: [],
      candidates: [{ captureId: "full", version: "full", fromIrSlot: 2, identity: "full-sha" }],
    });
    expect(full.rows[0]?.preflight).toBe("not-movable");
    const unread = planCaptureMigration({
      jobId: "job",
      state: profileState("all-kinds-store"),
      entries: null,
      candidates: [{ captureId: "a", version: "original", fromIrSlot: 2, identity: "sha" }],
    });
    expect(unread.rows[0]?.preflight).toBe("requires-read-back");
    const existing: StoreEntry[] = [{ number: 2, kind: "full", name: "Full", identity: "other" }];
    const conflict = planCaptureMigration({
      jobId: "job",
      state: profileState("all-kinds-store"),
      entries: existing,
      candidates: [{ captureId: "a", version: "original", fromIrSlot: 2, identity: "sha" }],
    });
    expect(conflict.rows[0]?.preflight).toBe("conflict");
    const duplicate = planCaptureMigration({
      jobId: "job",
      state: profileState("all-kinds-store"),
      entries: [{ number: 9, kind: "original", name: "Amp", identity: "sha" }],
      candidates: [{ captureId: "a", version: "original", fromIrSlot: 2, identity: "sha" }],
    });
    expect(duplicate.rows[0]?.detail).toContain("Model 9");
  });

  it("treats an already present capture at its number as verified instead of resending", () => {
    const plan = planCaptureMigration({
      jobId: "job",
      state: profileState("all-kinds-store"),
      entries: [{ number: 3, kind: "light16", name: "Amp", identity: "sha", localAssetId: "a" }],
      candidates: [{ captureId: "a", version: "light16", fromIrSlot: 3, identity: "sha" }],
    });
    expect(plan.rows[0]?.state).toBe("verified");
    expect(plan.canResume).toBe(false);
  });
});
