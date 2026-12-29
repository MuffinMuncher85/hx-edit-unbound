// A SharedArrayBuffer handshake between the synchronous session worker (which waits on Atomics) and the
// asynchronous USB transfer worker (which completes the request and notifies it).

const CONTROL_WORDS = 4;
const STATUS = 0;
const OK = 1;
const LENGTH = 2;
const FLAGS = 3;
const PENDING = 0;
const DONE = 1;
const TIMED_OUT = 1;
export const CONTROL_BYTES = CONTROL_WORDS * 4;
const ERROR_RESERVE = 1024;
const decoder = new TextDecoder();
const encoder = new TextEncoder();

export interface SharedTransfer {
  buffer: SharedArrayBuffer;
  control: Int32Array;
  payload: Uint8Array;
}

export interface TransferOutcome {
  ok: boolean;
  data?: Uint8Array;
  error?: string;
  timedOut?: boolean;
}

export interface TransferResult {
  ok: boolean;
  data: Uint8Array;
  timedOut: boolean;
  error: string;
}

/** Creates the shared transfer. */
export function createSharedTransfer(dataBytes: number): SharedTransfer {
  const buffer = new SharedArrayBuffer(CONTROL_BYTES + dataBytes + ERROR_RESERVE);
  return viewSharedTransfer(buffer);
}

/** Implements the `viewSharedTransfer` helper in the transfer buffer module. */
export function viewSharedTransfer(buffer: SharedArrayBuffer): SharedTransfer {
  return {
    buffer,
    control: new Int32Array(buffer, 0, CONTROL_WORDS),
    payload: new Uint8Array(buffer, CONTROL_BYTES, buffer.byteLength - CONTROL_BYTES),
  };
}

/** Implements the `completeSharedTransfer` helper in the transfer buffer module. */
export function completeSharedTransfer(transfer: SharedTransfer, outcome: TransferOutcome): void {
  const bytes = outcome.ok
    ? (outcome.data ?? new Uint8Array(0))
    : encoder.encode(outcome.error ?? "the USB transfer failed");
  const visible = bytes.length > transfer.payload.length ? bytes.subarray(0, transfer.payload.length) : bytes;
  transfer.payload.set(visible, 0);
  Atomics.store(transfer.control, LENGTH, visible.length);
  Atomics.store(transfer.control, FLAGS, outcome.timedOut ? TIMED_OUT : 0);
  Atomics.store(transfer.control, OK, outcome.ok ? 1 : 0);
  Atomics.store(transfer.control, STATUS, DONE);
  Atomics.notify(transfer.control, STATUS);
}

/** Implements the `awaitSharedTransfer` helper in the transfer buffer module. */
export function awaitSharedTransfer(transfer: SharedTransfer, waitMs: number): TransferResult | null {
  const waited = Atomics.wait(transfer.control, STATUS, PENDING, Math.max(1, Math.trunc(waitMs)));
  if (waited === "timed-out" || Atomics.load(transfer.control, STATUS) !== DONE) return null;
  const length = Atomics.load(transfer.control, LENGTH);
  const bytes = transfer.payload.slice(0, length);
  if (Atomics.load(transfer.control, OK) === 1) {
    return { ok: true, data: bytes, timedOut: Atomics.load(transfer.control, FLAGS) === TIMED_OUT, error: "" };
  }
  return { ok: false, data: new Uint8Array(0), timedOut: false, error: decoder.decode(bytes) };
}
