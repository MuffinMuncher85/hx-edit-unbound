// One placement decision for every capture surface. Historical capabilities cannot select storage, and a
// store-capable firmware never silently falls back to a User IR slot for a kind its store accepts.

import type { CapturePlacement } from "../../../shared/types/floorCapture";
import type { CaptureKind, FirmwareCapabilityState } from "../../../shared/types/floorFirmware";

/** Returns whether the firmware lists a block that can play this capture kind. */
export function blockSupportsCapture(state: FirmwareCapabilityState, kind: CaptureKind): boolean {
  if (state.status !== "current") return false;
  const blocks = state.capabilities.namBlocks.map((block) => block.symbol);
  if (kind === "full") return blocks.includes("HD2_AmpNAMA2Full");
  if (kind === "pedal") return blocks.includes("HD2_AmpNAMPedal");
  if (kind === "light14") return blocks.includes("HD2_AmpNAMLite14");
  if (kind === "light16") return blocks.includes("HD2_AmpNAMLite16");
  return blocks.includes("HD2_AmpNAMLite");
}

/** Selects the only permitted storage type, or explains why no placement is currently safe. */
export function requiredCaptureStorage(
  state: FirmwareCapabilityState,
  kind: CaptureKind,
): { kind: "store" | "ir-slot" | "blocked"; reason?: string } {
  if (state.status !== "current") {
    return {
      kind: "blocked",
      reason: state.status === "historical" ? "The Floor must be identified again." : state.reason,
    };
  }
  if (!blockSupportsCapture(state, kind))
    return { kind: "blocked", reason: "This firmware has no NAM block for that version." };
  const store = state.capabilities.captureStore;
  if (store.mode === "none") return { kind: "ir-slot" };
  if (storeSupports(store, kind)) return { kind: "store" };
  if (store.mode === "full-only") return { kind: "ir-slot" };
  return { kind: "blocked", reason: "This firmware does not keep that capture kind in its store." };
}

/** Reads the kind list without importing a second placement implementation into the renderer. */
function storeSupports(store: { kinds: readonly string[] }, kind: CaptureKind): boolean {
  return store.kinds.includes(kind);
}

/** Builds a placement only for a verified location belonging to the current connection. */
export function confirmedPlacement(
  state: FirmwareCapabilityState,
  kind: CaptureKind,
  location: { storage: "store" | "ir-slot"; number: number },
  confirmedGeneration?: string,
): CapturePlacement {
  const allowed = requiredCaptureStorage(state, kind);
  if (allowed.kind === "blocked")
    return { kind: "blocked", reason: allowed.reason ?? "This capture cannot be placed." };
  if (!confirmedGeneration || state.status !== "current" || confirmedGeneration !== state.capabilities.connectionId) {
    return { kind: "blocked", reason: "The Floor location has not been confirmed on this connection." };
  }
  if (allowed.kind !== location.storage) {
    return {
      kind: "blocked",
      reason: `This firmware requires the ${allowed.kind === "store" ? "capture store" : "User IR slot"} for that version.`,
    };
  }
  if (!Number.isInteger(location.number) || location.number < 1 || location.number > 128) {
    return { kind: "blocked", reason: "The Floor location number is invalid." };
  }
  return location.storage === "store"
    ? { kind: "store", number: location.number }
    : { kind: "ir-slot", number: location.number };
}
