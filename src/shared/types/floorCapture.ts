// Capture, version and store-entry DTOs shared by the local library, Floor services and renderer.
// These records describe content and confirmed placement; stored locations are not authoritative without a current read.

import type { CaptureKind } from "./floorFirmware";

export type CapturePlacement =
  | { kind: "local-only" }
  | { kind: "ir-slot"; number: number }
  | { kind: "store"; number: number }
  | { kind: "stale"; previousNumber: number; previousStorage: "store" | "ir-slot"; reason: string }
  | { kind: "blocked"; reason: string };

/** One capture the current Floor reports in its capture store. */
export interface StoreEntry {
  number: number;
  kind: CaptureKind;
  name: string;
  identity: string;
  length?: number;
  crc?: number;
  damaged?: boolean;
  picture?: string;
  localAssetId?: string;
}

export interface StoreList {
  connectionId: string;
  entries: readonly StoreEntry[];
}
