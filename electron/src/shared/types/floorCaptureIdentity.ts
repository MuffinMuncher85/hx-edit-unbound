// DTOs for capture numbering migrations and version-change plans. A plan is provisional and names its stale context.

import type { CaptureKind } from "./floorFirmware";

type MigrationPreflight =
  "planned" | "already-in-store" | "conflict" | "unreadable" | "requires-read-back" | "not-movable";
type MigrationRowState = "pending" | "copying" | "verified" | "failed" | "stopped" | "skipped" | "blocked";

export interface MigrationRow {
  rowId?: string;
  captureId: string;
  version: CaptureKind;
  ampId?: string;
  sourceIdentity?: string;
  identity?: string;
  fromIrSlot?: number;
  toStoreNumber?: number;
  targetPlace?: number;
  backupFile?: string;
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
  | { kind: "full-single-amp" }
  | { kind: "missing-version"; version: CaptureKind };

interface VersionSnapshotUse {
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

export interface VersionChangeStep {
  target: "version" | "snapshot" | "controller" | "restore";
  id: string;
  state: "confirmed" | "unchanged" | "refused" | "unknown" | "cancelled";
  detail?: string;
  previous?: string | number;
  requested?: string | number;
}

export interface VersionChangePutBack {
  version: CaptureKind;
  snapshots: readonly { snapshotId: string; ampNumber: number }[];
  controllers: readonly { kind: string; ampNumber: number }[];
}

export interface VersionChangeResult {
  outcomes: readonly VersionChangeStep[];
  putBack: VersionChangePutBack;
  restored: boolean;
  multiStep: boolean;
  canPutBack: boolean;
  undoNotice: string;
}

export interface VersionChangeProgress {
  phase: "preparing" | "writing" | "verifying" | "restored";
  done: number;
  total: number;
}
