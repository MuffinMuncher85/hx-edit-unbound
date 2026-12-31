// Main's single permanent-capture coordinator: read the current capability and inventory, make the pure placement
// decision, resolve bytes, submit one serialized worker intent and return its read-back-backed outcome.

import {
  planPermanentCapture,
  permanentCaptureTarget,
  requiredCaptureStorage,
  type PermanentCapturePlan,
} from "../../../domain/backend/firmware/capturePlacement";
import { captureStoreIdentity } from "../../../domain/backend/firmware/captureStoreProtocol";
import type { PermanentCaptureWorkerParams } from "../../../domain/backend/firmware/workerProtocol";
import type {
  CaptureAddress,
  CaptureStoreInfo,
  CaptureVersionRef,
  PermanentCaptureRequest,
  StoreList,
  TransferOutcome,
  TransferOutcomeState,
} from "../../../shared/types/floorCapture";
import type { DeviceOperation, DeviceOperationTarget } from "../../../shared/types/firmwareOperation";
import type { FirmwareCapabilities, FirmwareCapabilityState } from "../../../shared/types/floorFirmware";
import type { FirmwareOperationService } from "./FirmwareOperationService";

type CurrentCapabilityState = Extract<FirmwareCapabilityState, { status: "current" }>;

/** Bytes and display name resolved from the local library under the existing conversion boundary. */
interface PermanentCapturePayload {
  name: string;
  data: Uint8Array;
}

export interface PermanentCaptureServiceOptions {
  operations: Pick<FirmwareOperationService, "capabilities" | "capture" | "permanent">;
  payload: (capture: CaptureVersionRef) => Promise<PermanentCapturePayload>;
  irSlots?: () => readonly { number: number; identity: string }[];
  onProgress?: (outcome: TransferOutcome) => void;
}

interface PendingAttempt {
  connectionId: string;
  capture: CaptureVersionRef;
  address: CaptureAddress;
}

/** Coordinates one firmware-aware permanent capture transfer at a time through the shared queue. */
export class PermanentCaptureService {
  private pending = new Map<string, PendingAttempt>();

  /** Creates the coordinator over the shared operation owner and library payload resolver. */
  constructor(private readonly options: PermanentCaptureServiceOptions) {}

  /** Executes one install, replace or remove and reports only the worker's confirmed outcome. */
  async execute(request: PermanentCaptureRequest): Promise<TransferOutcome> {
    const target = permanentCaptureTarget(request);
    this.progress(request, "preparing");
    const state = await this.currentCapabilities(target);
    if (!state.ok) return this.terminal(request, "refused", state.reason);
    if (state.value.connectionId !== request.connectionId)
      return this.terminal(request, "refused", "The Floor connection changed before the transfer.");
    const allowed = requiredCaptureStorage({ status: "current", capabilities: state.value }, request.capture.version);
    if (allowed.kind === "blocked") return this.terminal(request, "refused", allowed.reason);
    const inventory = await this.inventory(state.value, allowed.kind, target);
    if (!inventory.ok) return this.terminal(request, "refused", inventory.reason);
    const plan = this.plan(request, state.value, inventory);
    if (plan.kind === "refused") return this.terminal(request, "refused", plan.reason);
    if (plan.kind === "unchanged") {
      this.pending.delete(pendingKey(request));
      return this.terminal(request, "unchanged", plan.reason, plan.address);
    }
    return this.submit(request, plan, target);
  }

  /** Returns the latest capability state through the shared serialized operation path. */
  private async currentCapabilities(
    target: DeviceOperationTarget,
  ): Promise<{ ok: true; value: FirmwareCapabilities } | { ok: false; reason: string }> {
    const operation = await this.options.operations.capabilities(target);
    if (operation.state !== "confirmed")
      return { ok: false, reason: operation.detail ?? "The Floor did not identify itself." };
    if (!isCurrentCapabilities(operation.value))
      return { ok: false, reason: "The Floor's capability record is not current." };
    return { ok: true, value: operation.value.capabilities };
  }

  /** Reads a fresh store information answer and inventory, or an empty IR-slot inventory. */
  private async inventory(
    capabilities: FirmwareCapabilities,
    storage: "store" | "ir-slot",
    target: DeviceOperationTarget,
  ): Promise<
    | { ok: true; info?: CaptureStoreInfo; list?: StoreList; irSlots: readonly { number: number; identity: string }[] }
    | { ok: false; reason: string }
  > {
    const irSlots = this.options.irSlots?.() ?? [];
    if (storage === "ir-slot") return { ok: true, irSlots };
    const info = await this.options.operations.capture({ action: "info" }, target);
    if (info.state !== "confirmed" || !isStoreInfo(info.value))
      return { ok: false, reason: info.detail ?? "The Floor's capture store could not be read." };
    const list = await this.options.operations.capture({ action: "list" }, target);
    if (list.state !== "confirmed" || !isStoreList(list.value))
      return { ok: false, reason: list.detail ?? "The Floor's capture list could not be read." };
    if (list.value.connectionId !== capabilities.connectionId)
      return { ok: false, reason: "The capture list belongs to another connection." };
    return { ok: true, info: info.value, list: list.value, irSlots };
  }

  /** Applies the pure placement rule and retains an unresolved retry's attempted destination. */
  private plan(
    request: PermanentCaptureRequest,
    capabilities: FirmwareCapabilities,
    inventory: { info?: CaptureStoreInfo; list?: StoreList; irSlots: readonly { number: number; identity: string }[] },
  ): PermanentCapturePlan {
    const prior = this.pending.get(pendingKey(request));
    const plan = planPermanentCapture({
      state: { status: "current", capabilities },
      capture: request.capture,
      mode: request.mode,
      connectionId: request.connectionId,
      ...(request.chosenAddress ? { chosenAddress: request.chosenAddress } : {}),
      ...(request.expectedIdentity ? { expectedIdentity: request.expectedIdentity } : {}),
      ...(inventory.info ? { info: inventory.info } : {}),
      ...(inventory.list ? { inventory: inventory.list } : {}),
      irSlots: inventory.irSlots,
    });
    if (prior && plan.kind === "install") {
      if (prior.address.storage !== plan.address.storage || !isFreeAddress(prior.address, inventory))
        return {
          kind: "refused",
          reason: "The earlier unresolved destination is no longer free; identify the Floor again.",
        };
      this.pending.delete(pendingKey(request));
      return { ...plan, address: prior.address };
    }
    if (!prior || plan.kind !== "install") this.pending.delete(pendingKey(request));
    return plan;
  }

  /** Resolves exact bytes and sends the validated worker intent. */
  private async submit(
    request: PermanentCaptureRequest,
    plan: Exclude<PermanentCapturePlan, { kind: "refused" | "unchanged" }>,
    target: DeviceOperationTarget,
  ): Promise<TransferOutcome> {
    let payload: PermanentCapturePayload | undefined;
    if (plan.kind !== "remove") {
      try {
        payload = await this.options.payload(request.capture);
      } catch (error) {
        return this.terminal(request, "failed", error instanceof Error ? error.message : String(error));
      }
      const identity = captureStoreIdentity(payload.data).identity;
      if (!request.capture.contentIdentity.startsWith(identity))
        return this.terminal(request, "refused", "The local capture bytes changed before the transfer.");
    }
    const params: PermanentCaptureWorkerParams = {
      request,
      address: plan.address,
      ...(payload ? { name: payload.name, data: payload.data } : {}),
    };
    this.progress(request, "writing", plan.address);
    const operation = await this.options.operations.permanent(params, target);
    const state = terminalState(operation);
    if (state === "unknown") this.rememberUnknown(request, plan.address);
    if (state === "confirmed" || state === "unchanged") this.pending.delete(pendingKey(request));
    return this.outcome(
      request,
      operation,
      state,
      plan.address,
      plan.kind === "replace" ? request.chosenAddress : undefined,
    );
  }

  /** Retains an uncertain destination so a later retry reads before choosing a number again. */
  private rememberUnknown(request: PermanentCaptureRequest, address: CaptureAddress): void {
    this.pending.set(pendingKey(request), {
      connectionId: request.connectionId,
      capture: request.capture,
      address,
    });
  }

  /** Publishes a non-terminal phase without ever attaching an address as confirmed. */
  private progress(request: PermanentCaptureRequest, state: TransferOutcomeState, address?: CaptureAddress): void {
    this.options.onProgress?.({
      operationId: 0,
      requestId: request.requestId,
      capture: request.capture,
      state,
      ...(address ? { address } : {}),
    });
  }

  /** Builds a terminal outcome with the common request/capture fields. */
  private terminal(
    request: PermanentCaptureRequest,
    state: TransferOutcomeState,
    reason?: string,
    address?: CaptureAddress,
  ): TransferOutcome {
    return {
      operationId: 0,
      requestId: request.requestId,
      capture: request.capture,
      state,
      ...(address ? { address } : {}),
      ...(reason ? { reason } : {}),
    };
  }

  /** Maps the shared device operation vocabulary into the transfer outcome, retaining replacement facts. */
  private outcome(
    request: PermanentCaptureRequest,
    operation: DeviceOperation,
    state: TransferOutcomeState,
    address: CaptureAddress,
    replaced: CaptureAddress | undefined,
  ): TransferOutcome {
    return {
      operationId: operation.id,
      requestId: request.requestId,
      capture: request.capture,
      state,
      ...(state === "refused" ? {} : { address }),
      ...(state === "confirmed" && replaced && request.expectedIdentity
        ? { replaced: { ...replaced, identity: request.expectedIdentity } }
        : {}),
      ...(operation.detail ? { reason: operation.detail } : {}),
    };
  }
}

/** Checks a capability-state guard before reading the worker's unknown value. */
function isCurrentCapabilities(value: unknown): value is CurrentCapabilityState {
  return !!value && typeof value === "object" && (value as { status?: unknown }).status === "current";
}

/** Validates the store-information envelope the worker adapter returned. */
function isStoreInfo(value: unknown): value is CaptureStoreInfo {
  if (!value || typeof value !== "object") return false;
  const info = value as { slots?: unknown; mounted?: unknown; format?: unknown };
  return typeof info.slots === "number" && typeof info.mounted === "boolean";
}

/** Validates a complete capture-list envelope. */
function isStoreList(value: unknown): value is StoreList {
  if (!value || typeof value !== "object") return false;
  const list = value as { connectionId?: unknown; entries?: unknown };
  return typeof list.connectionId === "string" && Array.isArray(list.entries);
}

/** Maps all device states into the shared transfer vocabulary. */
function terminalState(operation: DeviceOperation): TransferOutcomeState {
  if (operation.state === "confirmed") return "confirmed";
  if (operation.state === "unchanged") return "unchanged";
  if (operation.state === "refused") return "refused";
  if (operation.state === "cancelled") return "cancelled";
  if (operation.state === "failed") return "failed";
  if (operation.state === "unknown") return "unknown";
  return "failed";
}

/** Keys an uncertain attempt by the exact connection, capture, version and bytes. */
function pendingKey(request: PermanentCaptureRequest): string {
  return `${request.connectionId}|${request.capture.captureId}|${request.capture.version}|${request.capture.contentIdentity}`;
}

/** Checks whether a previously attempted install address is still free in the fresh inventory. */
function isFreeAddress(
  address: CaptureAddress,
  inventory: { list?: StoreList; irSlots: readonly { number: number; identity: string }[] },
): boolean {
  if (address.storage === "store") {
    if (!inventory.list || inventory.list.complete === false) return false;
    return !inventory.list.entries.some((entry) => entry.number === address.number);
  }
  return !inventory.irSlots.some((slot) => slot.number === address.number);
}
