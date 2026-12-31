// Renderer view models for capture placement. These are display/action helpers, not a second storage decision:
// they call the shared domain planner and show its answer consistently in every library surface.

import type { CaptureKind, FirmwareCapabilityState } from "../../../shared/types/floorFirmware";
import { requiredCaptureStorage } from "../../../domain/backend/firmware/capturePlacement";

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

/** Maps the selected default version to the capture kind used for its Floor placement label. */
export function defaultCaptureKind(version: string): CaptureKind {
  return version === "full" || version === "pedal" || version === "light16" || version === "light14"
    ? version
    : "original";
}
