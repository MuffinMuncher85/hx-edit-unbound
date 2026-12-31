// Preflight every known amp use before changing a NAM block's version.
// This is pure: the caller reads the block and later rechecks preset/load context before writing.

import type { VersionBlocker, VersionChangePlan } from "../../../shared/types/floorCaptureIdentity";
import type { CaptureKind } from "../../../shared/types/floorFirmware";

interface VersionSnapshotInput {
  snapshotId: string;
  snapshotName: string;
  effectiveAmpNumber?: number;
  savedAmpNumber?: number;
  targetVersionAvailable: boolean;
  needsWrite: boolean;
}

interface VersionControllerInput {
  kind: "exp-1" | "exp-2" | "footswitch";
  targetVersionAvailable: boolean;
}

export interface VersionChangeInput {
  presetId: string;
  blockId: string;
  currentVersion: CaptureKind;
  targetVersion: CaptureKind;
  currentSnapshot: string;
  snapshots: readonly VersionSnapshotInput[];
  controllers: readonly VersionControllerInput[];
  snapshotEdits: "recall" | "discard";
  installedVersions?: readonly CaptureKind[];
  expectedRevision: string;
  expectedLoadContext: string;
}

/** Builds a plan whose blockers cover snapshots, controllers, Full restrictions and Discard mode. */
export function buildVersionChangePlan(input: VersionChangeInput): VersionChangePlan {
  const blockers: VersionBlocker[] = [
    ...snapshotBlockers(input.snapshots, input.targetVersion),
    ...controllerBlockers(input.controllers, input.targetVersion),
    ...singleAmpBlockers(input),
    ...discardBlockers(input),
    ...missingVersionBlockers(input),
  ];
  const snapshots = input.snapshots.map((snapshot) => ({
    snapshotId: snapshot.snapshotId,
    snapshotName: snapshot.snapshotName,
    ...(snapshot.effectiveAmpNumber === undefined ? {} : { effectiveAmpNumber: snapshot.effectiveAmpNumber }),
    ...(snapshot.savedAmpNumber === undefined ? {} : { savedAmpNumber: snapshot.savedAmpNumber }),
    needsWrite: snapshot.needsWrite,
  }));
  return {
    presetId: input.presetId,
    blockId: input.blockId,
    currentVersion: input.currentVersion,
    targetVersion: input.targetVersion,
    currentSnapshot: input.currentSnapshot,
    snapshots,
    modelControllers: input.controllers.map((controller) => ({ kind: controller.kind })),
    blockers,
    ...(blockers.length > 0
      ? { proposedFix: "Choose an amp with the target version for every affected snapshot, then try again." }
      : {}),
    writesAllowed: blockers.length === 0,
    expectedRevision: input.expectedRevision,
    expectedLoadContext: input.expectedLoadContext,
  };
}

/** A current firmware that does not list the target version blocks the write before any block change. */
function missingVersionBlockers(input: VersionChangeInput): VersionBlocker[] {
  if (input.installedVersions === undefined) return [];
  return input.installedVersions.includes(input.targetVersion)
    ? []
    : [{ kind: "missing-version", version: input.targetVersion }];
}

/** Reports each snapshot whose amp lacks the requested version. */
function snapshotBlockers(snapshots: readonly VersionSnapshotInput[], version: CaptureKind): VersionBlocker[] {
  const out: VersionBlocker[] = [];
  for (const snapshot of snapshots) {
    const ampNumber = snapshot.effectiveAmpNumber ?? snapshot.savedAmpNumber;
    if (!snapshot.targetVersionAvailable && ampNumber !== undefined)
      out.push({ kind: "snapshot", snapshotName: snapshot.snapshotName, ampNumber, version });
  }
  return out;
}

/** Reports controller uses that cannot follow the version change. */
function controllerBlockers(controllers: readonly VersionControllerInput[], version: CaptureKind): VersionBlocker[] {
  return controllers
    .filter((controller) => !controller.targetVersionAvailable)
    .map((controller) => ({ kind: "controller", controller: controller.kind, ampNumber: 0, version }));
}

/** A Full can hold one amplifier; more than one distinct snapshot amp blocks version to Full. */
function singleAmpBlockers(input: VersionChangeInput): VersionBlocker[] {
  if (input.targetVersion !== "full") return [];
  const amps = new Set(
    input.snapshots.flatMap((snapshot) =>
      [snapshot.effectiveAmpNumber, snapshot.savedAmpNumber].filter((number): number is number => number !== undefined),
    ),
  );
  return amps.size > 1 ? [{ kind: "full-single-amp" }] : [];
}

/** Discard forgets changes between snapshots, so a multi-snapshot job is not permitted. */
function discardBlockers(input: VersionChangeInput): VersionBlocker[] {
  const changing = input.snapshots.filter((snapshot) => snapshot.needsWrite).map((snapshot) => snapshot.snapshotName);
  return input.snapshotEdits === "discard" && changing.length > 1 ? [{ kind: "discard", snapshots: changing }] : [];
}

/** A plan may execute only while its preset revision and load context still match the current session. */
export function versionPlanStillCurrent(plan: VersionChangePlan, revision: string, loadContext: string): boolean {
  return plan.expectedRevision === revision && plan.expectedLoadContext === loadContext;
}
