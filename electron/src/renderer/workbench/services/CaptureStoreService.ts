// Renderer capture-store actions. The bridge carries small typed commands and receives operation/capability messages;
// binary capture bytes stay out of this JSON channel and are transferred by the dedicated file/main path.

import type { FirmwareCapabilityState } from "../../../shared/types/floorFirmware";
import type { DeviceOperation } from "../../../shared/types/firmwareOperation";
import type { CaptureKind } from "../../../shared/types/floorFirmware";
import { requiredCaptureStorage } from "../../../domain/backend/firmware/capturePlacement";
import { firmwareOperationView } from "./FirmwareOperationService";
import { captureStorageAction } from "./CaptureLibraryModels";
import { takeFirmwareRequestId } from "./FirmwareRequestIds";

export interface FirmwareAskBridge {
  ask(name: string, value?: unknown): void;
}

/** Sends small capture-store actions over the existing Workbench bridge. */
export class CaptureStoreService {
  constructor(
    private readonly bridge: FirmwareAskBridge,
    private readonly view = firmwareOperationView,
  ) {}

  /** Requests the current store list only when the connected firmware has a store. */
  list(state: FirmwareCapabilityState): DeviceOperation | null {
    if (state.status !== "current" || state.capabilities.captureStore.mode === "none") return null;
    return this.send({ action: "list" });
  }

  /** Requests one stored capture's bytes. The operation result contains the validated binary value. */
  read(number: number): DeviceOperation | null {
    if (!Number.isInteger(number) || number < 1 || number > 128) return null;
    return this.send({ action: "read", number });
  }

  /** Requests removal of the number the player saw, including its expected identity. */
  remove(number: number, expectedIdentity: string): DeviceOperation | null {
    if (!Number.isInteger(number) || number < 1 || number > 128 || !expectedIdentity) return null;
    return this.send({ action: "delete", number, expectedIdentity });
  }

  /** Returns the same display/action model used by every capture surface. */
  storage(state: FirmwareCapabilityState, kind: CaptureKind): ReturnType<typeof captureStorageAction> {
    return captureStorageAction(state, kind);
  }

  /** Returns whether this kind is allowed to use the store in the current connection. */
  storeAllowed(state: FirmwareCapabilityState, kind: CaptureKind): boolean {
    return requiredCaptureStorage(state, kind).kind === "store";
  }

  /** Gets the latest operation snapshot after a request. */
  operation(id: number): DeviceOperation | undefined {
    return this.view.operationSnapshot().find((operation) => operation.id === id);
  }

  /** Sends one small request with a fresh operation id and returns the placeholder operation for lookup. */
  private send(params: {
    action: "list" | "read" | "delete";
    number?: number;
    expectedIdentity?: string;
  }): DeviceOperation {
    const id = takeFirmwareRequestId();
    this.bridge.ask("firmware", { id, method: "capture-store", params });
    const pending: DeviceOperation = {
      id,
      kind: "capture",
      target: params.number === undefined ? {} : { number: params.number },
      state: "queued",
      progress: { done: 0, total: 1 },
    };
    return pending;
  }
}
