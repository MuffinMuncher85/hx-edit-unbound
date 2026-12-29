// The USB link over an already-selected bulk interface. The Node `usb` binding lives in
// src/main/services/UsbNodeAdapter.ts; this class only moves transfers and maps timeouts.

import { ProtocolError } from "./errors";
import type { UsbLinkLike } from "./transport";
import type { UsbTrace } from "./types";

export interface UsbBulkDevice {
  // Returns the number of bytes written, or throws a transport error.
  write(endpoint: number, data: Uint8Array, timeoutMs: number): number;
  // Returns the bytes received, or null when the transfer timed out.
  read(endpoint: number, length: number, timeoutMs: number): Uint8Array | null;
  claimInterface?(interfaceNumber: number): void;
  releaseInterface?(interfaceNumber: number): void;
  close?(): void;
}

export interface UsbLinkOptions {
  device: UsbBulkDevice;
  inEndpoint: number;
  outEndpoint: number;
  mtu: number;
  product?: number;
  timeoutMs?: number;
  trace?: UsbTrace;
}

export class UsbLink implements UsbLinkLike {
  readonly mtu: number;
  readonly product?: number;
  private readonly device: UsbBulkDevice;
  private readonly inEndpoint: number;
  private readonly outEndpoint: number;
  private readonly timeoutMs: number;
  private readonly trace: UsbTrace;

  /** Initializes the UsbLink instance and its dependencies. */
  constructor(options: UsbLinkOptions) {
    this.device = options.device;
    this.inEndpoint = options.inEndpoint;
    this.outEndpoint = options.outEndpoint;
    this.mtu = options.mtu;
    this.product = options.product;
    this.timeoutMs = options.timeoutMs ?? 1000;
    this.trace = options.trace ?? (() => undefined);
  }

  /** Implements the `write` operation. */
  write(data: Uint8Array): void {
    let written: number;
    try {
      written = this.device.write(this.outEndpoint, data, 5000);
    } catch (error) {
      throw new ProtocolError("the USB write failed: " + String(error));
    }
    if (written !== data.length) {
      throw new ProtocolError("short USB write (" + written + " of " + data.length + " bytes)");
    }
  }

  /** Implements the `read` operation. */
  read(timeoutMs = 100): Uint8Array {
    try {
      return this.device.read(this.inEndpoint, this.mtu, timeoutMs) ?? new Uint8Array(0);
    } catch (error) {
      throw new ProtocolError("the USB read failed: " + String(error));
    }
  }

  /** Implements the `purge` helper in the USB link module. */
  purge(seconds = 1.0): void {
    const end = Date.now() / 1000 + seconds;
    while (Date.now() / 1000 < end) this.read(50);
  }

  /** Implements the `close` operation. */
  close(): void {
    try {
      this.device.releaseInterface?.(0);
    } catch (error) {
      this.trace("floor usb: could not release the interface (" + String(error) + ")");
    }
    try {
      this.device.close?.();
    } catch (error) {
      this.trace("floor usb: could not dispose the USB resources (" + String(error) + ")");
    }
  }
}
