// Build snapshot amplifier choices and write plans without touching the loaded preset.
// Full blocks refuse per-snapshot amps; copies and off actions are explicit snapshot write sequences.

import type { SnapshotAmpPlan } from "../../../shared/types/snapshotAmps";
import type { CaptureKind, NamBlockSymbol } from "../../../shared/types/floorFirmware";
import { canBlockPlay } from "./captureNumbering";

export interface SnapshotAmpCandidate {
  assetId: string;
  ampNumber: number;
  label: string;
  version: CaptureKind;
  onFloor: boolean;
}

export interface SnapshotAmpAssignment {
  snapshotId: string;
  snapshotName: string;
  ampNumber: number;
}

/** Returns only candidates the block may play, with Floor-resident choices first. */
export function ampChoicesForBlock(
  block: NamBlockSymbol,
  candidates: readonly SnapshotAmpCandidate[],
): SnapshotAmpCandidate[] {
  return candidates
    .filter((candidate) => canBlockPlay(block, candidate.version))
    .sort((left, right) => Number(right.onFloor) - Number(left.onFloor));
}

/** Plans changing one snapshot's amp and restoring the snapshot the player was editing. */
export function planSingleSnapshotAmp(
  currentSnapshot: string,
  snapshotId: string,
  ampNumber: number,
  current: readonly SnapshotAmpAssignment[],
): SnapshotAmpPlan {
  const already = current.find((item) => item.snapshotId === snapshotId)?.ampNumber === ampNumber;
  return {
    affectedSnapshots: already ? [] : [snapshotId],
    writes: already ? [] : [{ snapshotId, ampNumber }],
    requiresConfirmation: false,
    restoreSnapshotId: currentSnapshot,
  };
}

/** Plans copying one amp to selected snapshots; the caller confirms the multi-snapshot work. */
export function planCopySnapshotAmp(snapshotIds: readonly string[], ampNumber: number): SnapshotAmpPlan {
  const writes = [...new Set(snapshotIds)].map((snapshotId) => ({ snapshotId, ampNumber }));
  return {
    affectedSnapshots: writes.map((write) => write.snapshotId),
    writes,
    requiresConfirmation: writes.length > 1,
  };
}

/** Plans turning Amp per snapshot off while choosing one remaining amp. */
export function planDisableSnapshotAmps(
  remainingAmp: number,
  currentSnapshot: string,
  current: readonly SnapshotAmpAssignment[],
): SnapshotAmpPlan {
  const writes = current
    .filter((item) => item.ampNumber !== remainingAmp)
    .map((item) => ({ snapshotId: item.snapshotId, ampNumber: remainingAmp }));
  return {
    affectedSnapshots: writes.map((write) => write.snapshotId),
    writes,
    requiresConfirmation: writes.length > 1,
    restoreSnapshotId: currentSnapshot,
  };
}
