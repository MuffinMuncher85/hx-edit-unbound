// Shared snapshot-amplifier DTOs. A planned assignment is not a read-back or a single undoable transaction.

export interface SnapshotAmpPlan {
  affectedSnapshots: readonly string[];
  writes: readonly { snapshotId: string; ampNumber: number }[];
  requiresConfirmation: boolean;
  restoreSnapshotId?: string;
}

/** Context that makes a snapshot-amp plan valid and the snapshot to put back afterward. */
export interface SnapshotAmpExpectation {
  presetId: string;
  loadContext: string;
  startingSnapshotId: string;
  /** Snapshot Edits mode observed when the plan was built. */
  snapshotEdits?: "recall" | "discard";
}

/** One snapshot's result after a write and read-back or a refusal before it. */
export interface SnapshotAmpOutcome {
  snapshotId: string;
  ampNumber: number;
  state: "confirmed" | "unchanged" | "refused" | "unknown" | "cancelled";
  previousAmp?: number;
  detail?: string;
}

/** Ordered results; putBack is separate data and multi-step work never claims one undo. */
export interface SnapshotAmpResult {
  outcomes: readonly SnapshotAmpOutcome[];
  restored: boolean;
  multiStep: boolean;
  canPutBack: boolean;
  putBack: readonly { snapshotId: string; ampNumber: number }[];
}

/** Ordered progress for a snapshot-amp job. */
export interface SnapshotAmpProgress {
  phase: "preparing" | "writing" | "restored";
  done: number;
  total: number;
  snapshotId?: string;
}
