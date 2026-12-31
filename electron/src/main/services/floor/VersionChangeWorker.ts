// Executes one version-change plan through a small device port. It checks the preset/revision/load context before
// every write, preserves snapshot and controller values, reads back each result and offers put-back instead of undo.

import type { CaptureKind } from "../../../shared/types/floorFirmware";
import type {
  VersionChangePlan,
  VersionChangeProgress,
  VersionChangeResult,
} from "../../../shared/types/floorCaptureIdentity";
import { executeVersionChange } from "./VersionChangeRunner";

export interface VersionChangeContext {
  presetId: string;
  revision: string;
  loadContext: string;
  snapshotId: string;
  snapshotEdits: "recall" | "discard";
}

type VersionChangeWrite = { ok: true } | { ok: false; outcome: "refused" | "unknown"; detail: string };

/** Device operations the worker needs; the live adapter maps them to the existing snapshot/version actions. */
export interface VersionChangeDevicePort {
  context(): VersionChangeContext;
  readVersion(blockId: string): CaptureKind | null;
  writeVersion(blockId: string, version: CaptureKind): VersionChangeWrite;
  readSnapshotAmp(snapshotId: string): number | null;
  writeSnapshotAmp(snapshotId: string, ampNumber: number): VersionChangeWrite;
  readController(kind: "exp-1" | "exp-2" | "footswitch"): number | null;
  writeController(kind: "exp-1" | "exp-2" | "footswitch", ampNumber: number): VersionChangeWrite;
  recall(snapshotId: string): boolean;
  readInstalledVersions?(): readonly CaptureKind[];
}

/** Executes one preflighted plan with read-back for the version, every target snapshot and every changed controller. */
export class VersionChangeWorker {
  /** Runs a plan; the pure runner owns ordering, context checks, read-back and put-back data. */
  run(
    plan: VersionChangePlan,
    confirmed: boolean,
    port: VersionChangeDevicePort,
    signal?: AbortSignal,
    onProgress?: (progress: VersionChangeProgress) => void,
  ): VersionChangeResult {
    const installed = port.readInstalledVersions?.();
    const blocked =
      installed !== undefined && !installed.includes(plan.targetVersion)
        ? {
            ...plan,
            blockers: [...plan.blockers, { kind: "missing-version" as const, version: plan.targetVersion }],
            writesAllowed: false,
          }
        : plan;
    return executeVersionChange(blocked, confirmed, port, signal, onProgress);
  }
}
