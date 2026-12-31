// Device-scope rules for capability-driven UI. Helix LT participates in capture placement and slot checks;
// it does not advertise Levels or unsupported features.

import type { FirmwareCapabilityState } from "../../../shared/types/floorFirmware";

/** Whether the current device supports the capture placement workflows. */
export function supportsCapturePlacement(state: FirmwareCapabilityState): boolean {
  return state.status === "current";
}

/** Whether the current device supports Levels; only the Helix Floor is in this release's scope. */
export function supportsLevels(state: FirmwareCapabilityState): boolean {
  return state.status === "current" && state.capabilities.floorModel === "helix-floor";
}

/** A short, truthful scope note for a device, or an empty string for the primary Floor. */
export function deviceScopeNote(state: FirmwareCapabilityState): string {
  if (state.status !== "current") return "";
  return state.capabilities.floorModel === "helix-lt"
    ? "Helix LT: capture placement and slot checks; Levels is not available."
    : "";
}
