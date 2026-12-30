// Renderer-side firmware-operation view. Server messages are the only source of confirmed UI state;
// command acknowledgements do not set an operation to confirmed.

import { useSyncExternalStore } from "react";

import type { ServerMessage } from "../../../shared/protocol/messages";
import type { DeviceOperation } from "../../../shared/types/firmwareOperation";
import type { FirmwareCapabilityState } from "../../../shared/types/floorFirmware";

/** Holds the narrow operation/capability projection needed by firmware UI components. */
export class FirmwareOperationView {
  private operations: DeviceOperation[] = [];
  private capability: FirmwareCapabilityState = { status: "unavailable", reason: "The Floor has not been read." };
  private readonly listeners = new Set<() => void>();

  /** Subscribes to operation/capability changes for React's external-store hook. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Stable snapshot while nothing has changed. */
  readonly operationSnapshot = (): readonly DeviceOperation[] => this.operations;

  /** Stable capability snapshot while nothing has changed. */
  readonly capabilitySnapshot = (): FirmwareCapabilityState => this.capability;

  /** Consumes one host message and reports whether it belonged to this view. */
  receive(message: ServerMessage): boolean {
    if (message.type === "firmwareOperation") {
      const next = this.operations.filter((item) => item.id !== message.operation.id);
      this.operations = [...next, message.operation];
      this.notify();
      return true;
    }
    if (message.type === "firmwareCapabilities") {
      this.capability = message.state;
      this.notify();
      return true;
    }
    return false;
  }

  /** Notifies subscribers after replacing a snapshot. */
  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

export const firmwareOperationView = new FirmwareOperationView();

/** Reads the current operation list from the page's shared firmware-operation view. */
export function useFirmwareOperation(): readonly DeviceOperation[] {
  return useSyncExternalStore(
    firmwareOperationView.subscribe,
    firmwareOperationView.operationSnapshot,
    firmwareOperationView.operationSnapshot,
  );
}

/** Reads only the current connection's capability state. */
export function useFirmwareCapabilities(): FirmwareCapabilityState {
  return useSyncExternalStore(
    firmwareOperationView.subscribe,
    firmwareOperationView.capabilitySnapshot,
    firmwareOperationView.capabilitySnapshot,
  );
}
