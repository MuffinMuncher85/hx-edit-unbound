// Main-process client for the USB detection worker. It owns request correlation and worker lifetime; session startup
// keeps the worker alive until the live session has opened so Electron does not unload the native `usb` addon before
// the transfer worker can require it.

import { join } from "node:path";
import { Worker } from "node:worker_threads";

import type { UsbDeviceInfo } from "../../domain/backend/usb/types";
import {
  isUsbWorkerResponse,
  type UsbWorkerRequest,
  type UsbWorkerResponse,
} from "../../domain/backend/usb/workerProtocol";

export class UsbHardwareError extends Error {
  readonly code: string;

  /** Initializes the UsbHardwareError instance and its dependencies. */
  constructor(code: string, message: string) {
    super(message);
    this.name = "UsbHardwareError";
    this.code = code;
  }
}

interface PendingRequest {
  resolve: (response: UsbWorkerResponse) => void;
  reject: (error: Error) => void;
}

/** Returns the default worker path. */
function defaultWorkerPath(): string {
  return join(__dirname, "..", "workers", "usb-hardware.worker.js");
}

export class UsbHardwareService {
  private worker: Worker | null = null;
  private readonly pending = new Map<number, PendingRequest>();
  private nextId = 1;

  /** Initializes the UsbHardwareService instance and its dependencies. */
  constructor(private readonly workerPath = defaultWorkerPath()) {}

  /** Ensures the worker. */
  private ensureWorker(): Worker {
    if (this.worker !== null) return this.worker;
    const worker = new Worker(this.workerPath);
    worker.on("message", (raw: unknown) => this.onMessage(raw));
    worker.on("error", (error: Error) => this.failAll(error));
    worker.on("exit", (code: number) => {
      this.failAll(new Error("the USB worker exited with code " + code));
      this.worker = null;
    });
    this.worker = worker;
    return worker;
  }

  /** Handles the message event. */
  private onMessage(raw: unknown): void {
    if (!isUsbWorkerResponse(raw)) return;
    const pending = this.pending.get(raw.id);
    if (pending === undefined) return;
    this.pending.delete(raw.id);
    pending.resolve(raw);
  }

  /** Implements the `failAll` helper in the USB hardware service module. */
  private failAll(error: Error): void {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }

  /** Implements the `request` helper in the USB hardware service module. */
  private request(method: "devices" | "detect"): Promise<UsbWorkerResponse> {
    const id = this.nextId++;
    const request: UsbWorkerRequest = method === "devices" ? { id, method } : { id, method };
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        this.ensureWorker().postMessage(request);
      } catch (error) {
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  /** Implements the `devices` helper in the USB hardware service module. */
  async devices(): Promise<UsbDeviceInfo[]> {
    const response = await this.request("devices");
    if (!response.ok) throw new UsbHardwareError(response.error.code, response.error.message);
    if (response.method !== "devices")
      throw new UsbHardwareError("BAD_RESPONSE", "the USB worker answered the wrong method");
    return response.devices;
  }

  /** Implements the `detect` operation. */
  async detect(): Promise<UsbDeviceInfo | null> {
    const response = await this.request("detect");
    if (!response.ok) throw new UsbHardwareError(response.error.code, response.error.message);
    if (response.method !== "detect")
      throw new UsbHardwareError("BAD_RESPONSE", "the USB worker answered the wrong method");
    return response.device;
  }

  /** Implements the `dispose` helper in the USB hardware service module. */
  async dispose(): Promise<void> {
    const worker = this.worker;
    this.worker = null;
    this.failAll(new UsbHardwareError("DISPOSED", "the USB hardware service was disposed"));
    if (worker !== null) await worker.terminate();
  }
}
