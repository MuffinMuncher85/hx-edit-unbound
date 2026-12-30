// Renderer-facing wording for the connection's capability record and its device-specific feature scope.

import type { FirmwareCapabilityState } from "../../../shared/types/floorFirmware";
import {
  deviceScopeNote,
  supportsCapturePlacement,
  supportsLevels,
} from "../../../domain/backend/firmware/deviceScope";

/** Reads the current connection's scope without inventing support from a local preference. */
export class FirmwareCapabilityService {
  /** Whether capture placement is available for this connection. */
  capturePlacement(state: FirmwareCapabilityState): boolean {
    return supportsCapturePlacement(state);
  }

  /** Whether Levels may be advertised for this device. */
  levels(state: FirmwareCapabilityState): boolean {
    return supportsLevels(state);
  }

  /** Returns the route/editor note for the device, if it has a narrower scope. */
  scopeNote(state: FirmwareCapabilityState): string {
    return deviceScopeNote(state);
  }
}
