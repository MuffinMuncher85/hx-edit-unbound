// Capture, version and store-entry DTOs shared by the local library, Floor services and renderer.
// These records describe content and confirmed placement; stored locations are not authoritative without a current read.

import type { CaptureKind } from "./floorFirmware";

export type CapturePlacement =
  | { kind: "local-only" }
  | { kind: "ir-slot"; number: number }
  | { kind: "store"; number: number }
  | { kind: "stale"; previousNumber: number; previousStorage: "store" | "ir-slot"; reason: string }
  | { kind: "blocked"; reason: string };

/** One player-visible capture and its derived versions. */
export interface CaptureAsset {
  id: string;
  displayName: string;
  sourceMedia?: Uint8Array;
  picture?: string;
  gear?: string;
  category?: string;
  versions: readonly CaptureVersion[];
}

/** One playable rendering of a capture, with its last confirmed or prospective location. */
export interface CaptureVersion {
  assetId: string;
  kind: CaptureKind;
  localMedia?: Uint8Array;
  placement: CapturePlacement;
  confirmedGeneration?: string;
}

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
