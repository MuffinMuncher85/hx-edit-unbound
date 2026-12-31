// Pure execution helpers for one version-change plan. Every write is bound to the same preset/revision/load context
// and is confirmed by an independent read-back before the worker reports success.

import type { CaptureKind } from "../../../shared/types/floorFirmware";
import type {
  VersionChangePlan,
  VersionChangeProgress,
  VersionChangePutBack,
  VersionChangeResult,
  VersionChangeStep,
} from "../../../shared/types/floorCaptureIdentity";
import type { VersionChangeContext, VersionChangeDevicePort } from "./VersionChangeWorker";

function step(
  target: VersionChangeStep["target"],
  id: string,
  state: VersionChangeStep["state"],
  detail?: string,
  previous?: string | number,
  requested?: string | number,
): VersionChangeStep {
  return {
    target,
    id,
    state,
    ...(detail === undefined ? {} : { detail }),
    ...(previous === undefined ? {} : { previous }),
    ...(requested === undefined ? {} : { requested }),
  };
}

function sameContext(plan: VersionChangePlan, context: VersionChangeContext): boolean {
  return (
    plan.presetId === context.presetId &&
    plan.expectedRevision === context.revision &&
    plan.expectedLoadContext === context.loadContext
  );
}

function plannedWrites(plan: VersionChangePlan): VersionChangePlan["snapshots"] {
  return plan.snapshots.filter((snapshot) => snapshot.needsWrite);
}

function snapshotTarget(snapshot: VersionChangePlan["snapshots"][number]): number | null {
  return snapshot.effectiveAmpNumber ?? snapshot.savedAmpNumber ?? null;
}

function emptyPutBack(plan: VersionChangePlan): VersionChangePutBack {
  return { version: plan.currentVersion, snapshots: [], controllers: [] };
}

function refusal(plan: VersionChangePlan, reason: string, port: VersionChangeDevicePort): VersionChangeResult {
  return {
    outcomes: [step("version", plan.blockId, "refused", reason, plan.currentVersion, plan.targetVersion)],
    putBack: emptyPutBack(plan),
    restored: sameContext(plan, port.context()),
    multiStep: plannedWrites(plan).length > 1,
    canPutBack: false,
    undoNotice: "Nothing was written. No undo entry was created.",
  };
}

function preflight(plan: VersionChangePlan, confirmed: boolean, port: VersionChangeDevicePort): string | null {
  const context = port.context();
  if (!sameContext(plan, context)) return "The loaded preset or its revision changed; no version write was sent.";
  if (!plan.writesAllowed || plan.blockers.length > 0)
    return "The version change is blocked: fix the listed uses first.";
  if (subjectCount(plan) > 1 && !confirmed) return "The multi-snapshot version change needs confirmation.";
  if (context.snapshotEdits === "discard" && subjectCount(plan) > 1)
    return "Snapshot Edits is Discard; a multi-snapshot version change could lose values.";
  if (port.readVersion(plan.blockId) !== plan.currentVersion)
    return "The block's version is no longer the planned one.";
  if (plannedWrites(plan).some((snapshot) => snapshotTarget(snapshot) === null))
    return "A snapshot to preserve has no amp number.";
  return null;
}

function subjectCount(plan: VersionChangePlan): number {
  return plannedWrites(plan).length + 1;
}

function writeVersionStep(
  plan: VersionChangePlan,
  port: VersionChangeDevicePort,
): { outcome: VersionChangeStep; putBack?: { version: CaptureKind } } {
  const before = port.readVersion(plan.blockId);
  if (before === null)
    return { outcome: step("version", plan.blockId, "refused", "The block version could not be read.") };
  if (before !== plan.currentVersion)
    return { outcome: step("version", plan.blockId, "refused", "The block version changed before the write.") };
  const written = port.writeVersion(plan.blockId, plan.targetVersion);
  if (!written.ok)
    return { outcome: step("version", plan.blockId, written.outcome, written.detail, before, plan.targetVersion) };
  if (port.readVersion(plan.blockId) !== plan.targetVersion)
    return {
      outcome: step(
        "version",
        plan.blockId,
        "unknown",
        "The version read-back did not match.",
        before,
        plan.targetVersion,
      ),
    };
  return {
    outcome: step("version", plan.blockId, "confirmed", undefined, before, plan.targetVersion),
    putBack: { version: before },
  };
}

function writeSnapshotStep(
  snapshot: VersionChangePlan["snapshots"][number],
  port: VersionChangeDevicePort,
): { outcome: VersionChangeStep; putBack?: { snapshotId: string; ampNumber: number } } {
  const target = snapshotTarget(snapshot);
  const before = port.readSnapshotAmp(snapshot.snapshotId);
  if (target === null || before === null)
    return { outcome: step("snapshot", snapshot.snapshotId, "refused", "That snapshot amp could not be read.") };
  if (before === target)
    return { outcome: step("snapshot", snapshot.snapshotId, "unchanged", undefined, before, target) };
  const written = port.writeSnapshotAmp(snapshot.snapshotId, target);
  if (!written.ok)
    return { outcome: step("snapshot", snapshot.snapshotId, written.outcome, written.detail, before, target) };
  if (port.readSnapshotAmp(snapshot.snapshotId) !== target)
    return {
      outcome: step(
        "snapshot",
        snapshot.snapshotId,
        "unknown",
        "The snapshot read-back did not match.",
        before,
        target,
      ),
    };
  return {
    outcome: step("snapshot", snapshot.snapshotId, "confirmed", undefined, before, target),
    putBack: { snapshotId: snapshot.snapshotId, ampNumber: before },
  };
}

function keepControllers(
  plan: VersionChangePlan,
  port: VersionChangeDevicePort,
  before: Map<string, number | null>,
  putBack: VersionChangePutBack,
): VersionChangeStep[] {
  const outcomes: VersionChangeStep[] = [];
  for (const controller of plan.modelControllers) {
    const original = before.get(controller.kind) ?? null;
    const now = port.readController(controller.kind);
    if (original === null || now === null || original === now) continue;
    const written = port.writeController(controller.kind, original);
    if (!written.ok) {
      outcomes.push(step("controller", controller.kind, written.outcome, written.detail, now, original));
      continue;
    }
    if (port.readController(controller.kind) !== original) {
      outcomes.push(
        step("controller", controller.kind, "unknown", "The controller read-back did not match.", now, original),
      );
      continue;
    }
    putBack.controllers = [...putBack.controllers, { kind: controller.kind, ampNumber: now }];
    outcomes.push(step("controller", controller.kind, "confirmed", undefined, now, original));
  }
  return outcomes;
}

/** Writes each planned snapshot amp with a context check and read-back; returns how many steps were handled. */
function writeSnapshots(work: ChangeWork, stoppedAfterVersion: boolean): number {
  const { plan, port, signal, onProgress, outcomes, putBack } = work;
  let done = 1;
  let stopped = stoppedAfterVersion;
  for (const snapshot of plannedWrites(plan)) {
    if (stopped || signal?.aborted || !sameContext(plan, port.context())) {
      stopped = true;
      outcomes.push(step("snapshot", snapshot.snapshotId, "cancelled", "Not written after an earlier stop."));
      continue;
    }
    const one = writeSnapshotStep(snapshot, port);
    outcomes.push(one.outcome);
    done += 1;
    if (one.putBack) putBack.snapshots = [...putBack.snapshots, one.putBack];
    if (one.outcome.state === "refused" || one.outcome.state === "unknown") stopped = true;
    onProgress?.({ phase: "writing", done, total: subjectCount(plan) });
  }
  return done;
}

/** Builds the result and its honest multi-step undo wording. */
function resultOf(
  outcomes: VersionChangeStep[],
  putBack: VersionChangePutBack,
  restored: boolean,
  total: number,
): VersionChangeResult {
  const changed = outcomes.some((item) => item.target !== "restore" && item.state === "confirmed");
  return {
    outcomes,
    putBack,
    restored,
    multiStep: total > 1,
    canPutBack: changed,
    undoNotice: changed
      ? "A version change is multiple steps, not one undo entry. Use put-back to restore the earlier version and snapshot values."
      : "Nothing was changed; no undo entry was created.",
  };
}

/** Restores the starting snapshot, keeps controllers and builds the final read-back result. */
function finishChange(
  work: ChangeWork,
  controllerBefore: Map<string, number | null>,
  startingSnapshotId: string,
): VersionChangeResult {
  const { plan, port, onProgress, outcomes, putBack } = work;
  const total = subjectCount(plan);
  outcomes.push(...keepControllers(plan, port, controllerBefore, putBack));
  const restored = port.recall(startingSnapshotId);
  outcomes.push(
    step(
      "restore",
      startingSnapshotId,
      restored ? "confirmed" : "refused",
      restored ? undefined : "The starting snapshot could not be recalled.",
    ),
  );
  onProgress?.({ phase: "restored", done: total, total });
  return resultOf(outcomes, putBack, restored, total);
}

interface ChangeWork {
  plan: VersionChangePlan;
  port: VersionChangeDevicePort;
  signal: AbortSignal | undefined;
  onProgress: ((progress: VersionChangeProgress) => void) | undefined;
  outcomes: VersionChangeStep[];
  putBack: VersionChangePutBack;
}

/** Runs a preflighted plan through the device port with ordered snapshot writes, controller restoration and read-back. */
export function executeVersionChange(
  plan: VersionChangePlan,
  confirmed: boolean,
  port: VersionChangeDevicePort,
  signal?: AbortSignal,
  onProgress?: (progress: VersionChangeProgress) => void,
): VersionChangeResult {
  onProgress?.({ phase: "preparing", done: 0, total: subjectCount(plan) });
  const refusalText = preflight(plan, confirmed, port);
  if (refusalText) return refusal(plan, refusalText, port);
  const context = port.context();
  const outcomes: VersionChangeStep[] = [];
  const putBack = emptyPutBack(plan);
  const work = { plan, port, signal, onProgress, outcomes, putBack };
  const controllerBefore = new Map(
    plan.modelControllers.map((item) => [item.kind, port.readController(item.kind)] as const),
  );
  const version = writeVersionStep(plan, port);
  outcomes.push(version.outcome);
  writeSnapshots(work, version.outcome.state === "refused" || version.outcome.state === "unknown");
  if (version.putBack) putBack.version = version.putBack.version;
  return finishChange(work, controllerBefore, context.snapshotId);
}
