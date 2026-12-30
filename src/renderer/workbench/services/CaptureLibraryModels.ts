// Renderer view models for capture placement. These are display/action helpers, not a second storage decision:
// they call the shared domain planner and show its answer consistently in every library surface.

import type { CapturePlacement } from "../../../shared/types/floorCapture";
import type { CaptureKind, FirmwareCapabilityState } from "../../../shared/types/floorFirmware";
import { requiredCaptureStorage } from "../../../domain/backend/firmware/capturePlacement";

/** Returns the human-readable placement for a library row or block preview. */
export function capturePlacementLabel(placement: CapturePlacement): string {
  if (placement.kind === "local-only") return "Only on this PC";
  if (placement.kind === "store") return `Model ${placement.number}`;
  if (placement.kind === "ir-slot") return `User IR slot ${placement.number}`;
  if (placement.kind === "stale") return `Previously slot ${placement.previousNumber} · ${placement.reason}`;
  return placement.reason;
}

/** Describes the only permitted storage destination for a capture kind in the current connection. */
export function captureStorageAction(
  state: FirmwareCapabilityState,
  kind: CaptureKind,
): { available: boolean; target: "store" | "ir-slot" | "none"; label: string; reason?: string } {
  const placement = requiredCaptureStorage(state, kind);
  if (placement.kind === "blocked")
    return { available: false, target: "none", label: "Put on Floor", reason: placement.reason };
  return placement.kind === "store"
    ? { available: true, target: "store", label: "Put on Floor" }
    : { available: true, target: "ir-slot", label: "Load on Floor" };
}
