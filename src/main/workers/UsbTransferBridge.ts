// The session-worker side of the live USB link: writes a SharedArrayBuffer request, blocks the session
// worker's thread until the transfer worker answers, and maps failures back to ProtocolError.

import { join } from "node:path";
import { Worker } from "node:worker_threads";

import { ProtocolError } from "../../domain/backend/usb/errors";
import type { UsbLinkLike } from "../../domain/backend/usb/transport";
import { awaitSharedTransfer, createSharedTransfer } from "./transferBuffer";

const OPEN_WAIT_MS = 15000;
const CLOSE_WAIT_MS = 3000;
const READ_MARGIN_MS = 3000;
const WRITE_WAIT_MS = 9000;

interface TransferRequest {
  kind: "open" | "read" | "write" | "close";
  buffer: SharedArrayBuffer;
  length?: number;
  timeoutMs?: number;
}

/** Returns the default transfer worker path. */
function defaultTransferWorkerPath(): string {
  return join(__dirname, "usb-transfer.worker.js");
}

export class UsbTransferBridge implements UsbLinkLike {
  private worker: Worker | null = null;
  private linkMtu = 512;
  private linkProduct: number | undefined;
  private lastError: string | null = null;

  /** Initializes the UsbTransferBridge instance and its dependencies. */
  constructor(private readonly workerPath = defaultTransferWorkerPath()) {}

  /** Returns the mtu value. */
  get mtu(): number {
    return this.linkMtu;
  }

  /** Returns the product value. */
  get product(): number | undefined {
    return this.linkProduct;
  }

  /** Handles the worker error. */
  private handleWorkerError(error: Error): void {
    this.lastError = error.message;
  }

  /** Starts the worker. */
  private startWorker(): Worker {
    const worker = new Worker(this.workerPath);
    worker.on("error", (error: Error) => this.handleWorkerError(error));
    worker.on("exit", (code: number) => {
      if (code !== 0) this.lastError = "the USB transfer worker exited with code " + code;
    });
    this.worker = worker;
    return worker;
  }

  /** Implements the `connect` operation. */
  connect(): void {
    if (this.worker !== null) return;
    const worker = this.startWorker();
    const transfer = createSharedTransfer(8);
    const request: TransferRequest = { kind: "open", buffer: transfer.buffer };
    worker.postMessage(request);
    const result = awaitSharedTransfer(transfer, OPEN_WAIT_MS);
    if (result === null) {
      this.abortWorker();
      throw new ProtocolError(this.lastError ?? "the USB transfer worker did not answer the open request");
    }
    if (!result.ok) {
      this.abortWorker();
      throw new ProtocolError(result.error);
    }
    if (result.data.length < 8) {
      this.abortWorker();
      throw new ProtocolError("the USB transfer worker sent an incomplete open reply");
    }
    const view = new DataView(result.data.buffer, result.data.byteOffset, 8);
    this.linkMtu = view.getUint32(0, true);
    this.linkProduct = view.getUint32(4, true);
  }

  /** Implements the `read` operation. */
  read(timeoutMs = 100): Uint8Array {
    if (this.worker === null) throw new ProtocolError("the USB link is not open");
    const transfer = createSharedTransfer(this.linkMtu);
    const request: TransferRequest = { kind: "read", buffer: transfer.buffer, length: this.linkMtu, timeoutMs };
    this.worker.postMessage(request);
    const result = awaitSharedTransfer(transfer, timeoutMs + READ_MARGIN_MS);
    if (result === null) throw new ProtocolError(this.readFailure("no answer from the USB transfer worker"));
    if (!result.ok) throw new ProtocolError(this.readFailure(result.error));
    return result.timedOut ? new Uint8Array(0) : result.data;
  }

  /** Implements the `write` operation. */
  write(data: Uint8Array): void {
    if (this.worker === null) throw new ProtocolError("the USB link is not open");
    const transfer = createSharedTransfer(data.length);
    transfer.payload.set(data.subarray(0, transfer.payload.length), 0);
    const request: TransferRequest = {
      kind: "write",
      buffer: transfer.buffer,
      length: data.length,
    };
    this.worker.postMessage(request);
    const result = awaitSharedTransfer(transfer, WRITE_WAIT_MS);
    if (result === null) throw new ProtocolError(this.writeFailure("no answer from the USB transfer worker"));
    if (!result.ok) throw new ProtocolError(this.writeFailure(result.error));
  }

  /** Implements the `purge` helper in the USB transfer bridge module. */
  purge(seconds = 1.0): void {
    const end = Date.now() + seconds * 1000;
    while (Date.now() < end) this.read(50);
  }

  /** Implements the `close` operation. */
  close(): void {
    const worker = this.worker;
    if (worker === null) return;
    const transfer = createSharedTransfer(0);
    worker.postMessage({ kind: "close", buffer: transfer.buffer } satisfies TransferRequest);
    awaitSharedTransfer(transfer, CLOSE_WAIT_MS);
    this.abortWorker();
  }

  /** Implements the `abortWorker` helper in the USB transfer bridge module. */
  private abortWorker(): void {
    const worker = this.worker;
    this.worker = null;
    this.lastError = null;
    if (worker !== null) void worker.terminate();
  }

  /** Reads the failure. */
  private readFailure(reason: string): string {
    return "the USB read failed: " + (this.lastError ?? reason);
  }

  /** Writes the failure. */
  private writeFailure(reason: string): string {
    return "the USB write failed: " + (this.lastError ?? reason);
  }
}
