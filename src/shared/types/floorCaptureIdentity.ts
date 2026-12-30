// DTOs for capture numbering migrations and version-change plans. A plan is provisional and names its stale context.

import type { CaptureKind } from "./floorFirmware";

export type MigrationPreflight =
  "planned" | "already-in-store" | "conflict" | "unreadable" | "requires-read-back" | "not-movable";
export type MigrationRowState = "pending" | "copying" | "verified" | "failed" | "stopped" | "skipped" | "blocked";

export interface MigrationRow {
  captureId: string;
  version: CaptureKind;
  identity?: string;
  fromIrSlot?: number;
  toStoreNumber?: number;
  preflight: MigrationPreflight;
  state: MigrationRowState;
  detail: string;
}

export interface CaptureMigrationView {
  id: string;
  connectionId: string;
  rows: readonly MigrationRow[];
  running: boolean;
  canResume: boolean;
  canStop?: boolean;
}

export type VersionBlocker =
  | { kind: "snapshot"; snapshotName: string; ampNumber: number; version: CaptureKind }
  | { kind: "controller"; controller: "exp-1" | "exp-2" | "footswitch"; ampNumber: number; version: CaptureKind }
  | { kind: "discard"; snapshots: readonly string[] }
  | { kind: "full-single-amp" };

export interface VersionSnapshotUse {
  snapshotId: string;
  snapshotName: string;
  effectiveAmpNumber?: number;
  savedAmpNumber?: number;
  needsWrite: boolean;
}

export interface VersionChangePlan {
  presetId: string;
  blockId: string;
  currentVersion: CaptureKind;
  targetVersion: CaptureKind;
  currentSnapshot: string;
  snapshots: readonly VersionSnapshotUse[];
  modelControllers: readonly { kind: "exp-1" | "exp-2" | "footswitch"; minNumber?: number; maxNumber?: number }[];
  blockers: readonly VersionBlocker[];
  proposedFix?: string;
  writesAllowed: boolean;
  expectedRevision: string;
  expectedLoadContext: string;
}
