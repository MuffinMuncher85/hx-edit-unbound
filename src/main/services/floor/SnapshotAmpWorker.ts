// Executes a snapshot-amp plan through a small device port. It rechecks preset/load context, reads before and
// after every write, restores the starting snapshot and returns put-back data without claiming one undo step.

import type {
  SnapshotAmpExpectation,
  SnapshotAmpOutcome,
  SnapshotAmpPlan,
  SnapshotAmpProgress,
  SnapshotAmpResult,
} from "../../../shared/types/snapshotAmps";

export interface SnapshotAmpContext {
  presetId: string;
  loadContext: string;
  snapshotId: string;
}

export interface SnapshotAmpDevicePort {
  context(): SnapshotAmpContext;
  snapshotIds(): readonly string[];
  readAmp(snapshotId: string): number | null;
  writeAmp(
    snapshotId: string,
    ampNumber: number,
  ): { ok: true } | { ok: false; outcome: "refused" | "unknown"; detail: string };
  recall(snapshotId: string): boolean;
}

/** A write that cannot see its own target anymore must not treat the earlier value as confirmation. */
function outcome(
  snapshotId: string,
  ampNumber: number,
  state: SnapshotAmpOutcome["state"],
  detail?: string,
  previousAmp?: number,
): SnapshotAmpOutcome {
  return {
    snapshotId,
    ampNumber,
    state,
    ...(previousAmp === undefined ? {} : { previousAmp }),
    ...(detail === undefined ? {} : { detail }),
  };
}

/** Whether the preset/load context the plan was built against is still the live one. */
function sameContext(expected: SnapshotAmpExpectation, context: SnapshotAmpContext): boolean {
  return expected.presetId === context.presetId && expected.loadContext === context.loadContext;
}

/** Validates context, confirmation and target snapshots before the first write. */
function preflight(
  plan: SnapshotAmpPlan,
  expected: SnapshotAmpExpectation,
  confirmed: boolean,
  port: SnapshotAmpDevicePort,
): string | null {
  const context = port.context();
  if (!sameContext(expected, context)) return "The loaded preset or its load context has changed.";
  if (plan.requiresConfirmation && !confirmed) return "The multi-snapshot plan needs confirmation before writing.";
  if (expected.snapshotEdits === "discard" && plan.writes.length > 1)
    return "Snapshot Edits is Discard: a multi-snapshot amp job could lose values.";
  const ids = new Set(port.snapshotIds());
  if (!ids.has(expected.startingSnapshotId)) return "The starting snapshot is no longer in this preset.";
  if (plan.writes.some((write) => !ids.has(write.snapshotId))) return "A target snapshot is no longer in this preset.";
  return null;
}

/** Writes each row with a read before and after; stops remaining rows on context loss or an uncertain write. */
function executeWrites(
  plan: SnapshotAmpPlan,
  expected: SnapshotAmpExpectation,
  port: SnapshotAmpDevicePort,
  signal?: AbortSignal,
  onProgress?: (progress: SnapshotAmpProgress) => void,
): { outcomes: SnapshotAmpOutcome[]; putBack: { snapshotId: string; ampNumber: number }[] } {
  const outcomes: SnapshotAmpOutcome[] = [];
  const putBack: { snapshotId: string; ampNumber: number }[] = [];
  let stopped: string | null = null;
  for (const [index, write] of plan.writes.entries()) {
    if (stopped) {
      outcomes.push(outcome(write.snapshotId, write.ampNumber, "cancelled", stopped));
      continue;
    }
    if (signal?.aborted || !sameContext(expected, port.context())) {
      stopped = signal?.aborted ? "Cancelled." : "The preset changed.";
      outcomes.push(outcome(write.snapshotId, write.ampNumber, "cancelled", stopped));
      continue;
    }
    const step = writeOne(port, write.snapshotId, write.ampNumber);
    outcomes.push(step.outcome);
    onProgress?.({
      phase: "writing",
      done: index + 1,
      total: plan.writes.length,
      snapshotId: write.snapshotId,
    });
    if (step.putBack) putBack.push(step.putBack);
    if (step.stop) stopped = step.stop;
  }
  return { outcomes, putBack };
}

/** Performs one snapshot write with a pre-read and an independent read-back. */
function writeOne(
  port: SnapshotAmpDevicePort,
  snapshotId: string,
  ampNumber: number,
): {
  outcome: SnapshotAmpOutcome;
  putBack?: { snapshotId: string; ampNumber: number };
  stop?: string;
} {
  const before = port.readAmp(snapshotId);
  if (before === null) {
    return { outcome: outcome(snapshotId, ampNumber, "refused", "That snapshot's amp could not be read.") };
  }
  if (before === ampNumber) {
    return { outcome: outcome(snapshotId, ampNumber, "unchanged", undefined, before) };
  }
  const written = port.writeAmp(snapshotId, ampNumber);
  if (!written.ok) {
    return {
      outcome: outcome(snapshotId, ampNumber, written.outcome, written.detail, before),
      stop: written.outcome === "unknown" ? "A previous write is uncertain." : written.detail,
    };
  }
  const after = port.readAmp(snapshotId);
  if (after !== ampNumber) {
    return {
      outcome: outcome(snapshotId, ampNumber, "unknown", "The read-back did not match the requested amp.", before),
      stop: "A previous write is uncertain.",
    };
  }
  return {
    outcome: outcome(snapshotId, ampNumber, "confirmed", undefined, before),
    putBack: { snapshotId, ampNumber: before },
  };
}

/** Runs one plan bound to one block/device port. */
export class SnapshotAmpWorker {
  run(
    plan: SnapshotAmpPlan,
    expected: SnapshotAmpExpectation,
    confirmed: boolean,
    port: SnapshotAmpDevicePort,
    signal?: AbortSignal,
    onProgress?: (progress: SnapshotAmpProgress) => void,
  ): SnapshotAmpResult {
    onProgress?.({ phase: "preparing", done: 0, total: plan.writes.length });
    const refusal = preflight(plan, expected, confirmed, port);
    if (refusal) {
      return {
        outcomes: plan.writes.map((write) => outcome(write.snapshotId, write.ampNumber, "refused", refusal)),
        restored: true,
        multiStep: plan.writes.length > 1,
        canPutBack: false,
        putBack: [],
      };
    }
    const { outcomes, putBack } = executeWrites(plan, expected, port, signal, onProgress);
    const restored = port.recall(expected.startingSnapshotId);
    onProgress?.({ phase: "restored", done: plan.writes.length, total: plan.writes.length });
    const written = outcomes.some((item) => item.state === "confirmed");
    return {
      outcomes,
      restored,
      multiStep: plan.writes.length > 1,
      canPutBack: plan.writes.length > 1 && written,
      putBack,
    };
  }
}
