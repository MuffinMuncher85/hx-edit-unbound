// Shared snapshot-amplifier DTOs. A planned assignment is not a read-back or a single undoable transaction.

export type SnapshotAmpAvailability =
  "compatible-locally" | "compatible-on-floor-only" | "missing-version" | "unusable";

export interface SnapshotAmpSelection {
  snapshotId: string;
  ampNumber?: number;
  captureAssetId?: string;
  label: string;
  availability: SnapshotAmpAvailability;
}

export interface SnapshotAmpPlan {
  affectedSnapshots: readonly string[];
  writes: readonly { snapshotId: string; ampNumber: number }[];
  requiresConfirmation: boolean;
  restoreSnapshotId?: string;
}
