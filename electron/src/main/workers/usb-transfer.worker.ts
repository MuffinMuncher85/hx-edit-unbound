// The asynchronous half of the live USB link: one worker owns the libusb device and completes the
// SharedArrayBuffer requests the session worker blocks on.

import { parentPort } from "node:worker_threads";

import { openUsbNodeLink, type UsbNodeLink } from "../services/UsbNodeLink";
import { CONTROL_BYTES, completeSharedTransfer, viewSharedTransfer, type TransferOutcome } from "./transferBuffer";

interface TransferRequest {
  kind: "open" | "read" | "write" | "close";
  buffer: SharedArrayBuffer;
  length?: number;
  timeoutMs?: number;
}

/** Checks whether the value is a record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parses the request. */
function parseRequest(raw: unknown): TransferRequest | null {
  if (!isRecord(raw)) return null;
  const kind = raw.kind;
  if (kind !== "open" && kind !== "read" && kind !== "write" && kind !== "close") return null;
  if (!(raw.buffer instanceof SharedArrayBuffer)) return null;
  return {
    kind,
    buffer: raw.buffer,
    ...(typeof raw.length === "number" ? { length: raw.length } : {}),
    ...(typeof raw.timeoutMs === "number" ? { timeoutMs: raw.timeoutMs } : {}),
  };
}

/** Returns the error text. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Opens the info. */
function openInfo(link: UsbNodeLink): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setUint32(0, link.mtu, true);
  new DataView(bytes.buffer).setUint32(4, link.product, true);
  return bytes;
}

/** Writes the data. */
function writeData(request: TransferRequest): Uint8Array {
  const view = new Uint8Array(request.buffer, CONTROL_BYTES);
  return view.slice(0, request.length ?? 0);
}

/** Implements the `perform` helper in the USB transfer.worker module. */
async function perform(
  request: TransferRequest,
  link: UsbNodeLink | null,
): Promise<{ link: UsbNodeLink | null; outcome: TransferOutcome }> {
  if (request.kind === "open") {
    const opened = await openUsbNodeLink();
    if (opened === null) throw new Error('The optional Node "usb" package is not installed.');
    return { link: opened, outcome: { ok: true, data: openInfo(opened) } };
  }
  if (request.kind === "close") {
    if (link !== null) await link.close();
    return { link: null, outcome: { ok: true } };
  }
  if (link === null) throw new Error("The USB link is not open.");
  if (request.kind === "write") {
    await link.write(writeData(request));
    return { link, outcome: { ok: true } };
  }
  const data = await link.read(request.length ?? link.mtu, request.timeoutMs ?? 100);
  if (data === null) return { link, outcome: { ok: true, timedOut: true } };
  return { link, outcome: { ok: true, data } };
}

let link: UsbNodeLink | null = null;

/** Implements the `answer` helper in the USB transfer.worker module. */
async function answer(request: TransferRequest): Promise<void> {
  const transfer = viewSharedTransfer(request.buffer);
  try {
    const result = await perform(request, link);
    link = result.link;
    completeSharedTransfer(transfer, result.outcome);
  } catch (error) {
    completeSharedTransfer(transfer, { ok: false, error: errorText(error) });
  }
}

const port = parentPort;
if (port === null) {
  throw new Error("the USB transfer worker must run inside a worker thread");
}

port.on("message", (raw: unknown) => {
  const request = parseRequest(raw);
  if (request !== null) void answer(request);
});
