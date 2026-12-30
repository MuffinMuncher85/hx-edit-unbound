// Pure state transitions for the serialized Floor operation shown in the UI.
// In particular, a write that may have reached the floor becomes unknown, never a retryable "not sent".

import type {
  DeviceOperation,
  DeviceOperationKind,
  DeviceOperationState,
  DeviceOperationTarget,
} from "../../../shared/types/firmwareOperation";

const TERMINAL: readonly DeviceOperationState[] = [
  "confirmed",
  "unchanged",
  "refused",
  "unknown",
  "cancelled",
  "failed",
];
const TRANSITIONS: Readonly<Record<DeviceOperationState, readonly DeviceOperationState[]>> = {
  queued: ["preparing", "writing", "cancelled"],
  preparing: ["writing", "unchanged", "refused", "failed", "cancelled"],
  writing: ["verifying", "confirmed", "unchanged", "refused", "unknown", "failed"],
  verifying: ["confirmed", "unchanged", "refused", "unknown", "failed"],
  confirmed: [],
  unchanged: [],
  refused: [],
  unknown: ["confirmed", "unchanged", "refused"],
  cancelled: [],
  failed: [],
};

/** Creates a queued operation with no progress yet. */
export function newDeviceOperation(
  id: number,
  kind: DeviceOperationKind,
  target: DeviceOperationTarget,
): DeviceOperation {
  return { id, kind, target, state: "queued", progress: { done: 0, total: 1 } };
}

/** Reports whether no further write may run as part of this operation. */
export function isDeviceOperationTerminal(state: DeviceOperationState): boolean {
  return TERMINAL.includes(state);
}

/** Applies one legal transition and returns a new immutable operation record. */
export function transitionDeviceOperation(
  operation: DeviceOperation,
  next: DeviceOperationState,
  detail?: string,
): DeviceOperation {
  if (!TRANSITIONS[operation.state].includes(next)) {
    throw new Error(`Cannot move Floor operation from ${operation.state} to ${next}.`);
  }
  const progress =
    next === "confirmed" || next === "unchanged"
      ? { ...operation.progress, done: operation.progress.total }
      : operation.progress;
  return { ...operation, state: next, progress, ...(detail === undefined ? {} : { detail }) };
}

/** A retry after an unknown write must first read the same target to settle its state. */
export function needsFreshReadBeforeRetry(operation: DeviceOperation): boolean {
  return operation.state === "unknown";
}

/** True only when the intended state was confirmed by a fresh read. */
export function isConfirmedDeviceOperation(operation: DeviceOperation): boolean {
  return operation.state === "confirmed";
}
