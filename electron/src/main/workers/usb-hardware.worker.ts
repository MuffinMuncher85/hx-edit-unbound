// The USB worker: device discovery and the live Floor session. The session's libusb transfers are delegated to
// usb-transfer.worker through a blocking bridge, so the session itself stays synchronous inside this worker.

import { parentPort } from "node:worker_threads";

import { detectEditable, devicesFromDetected } from "../../domain/backend/usb/device";
import { createUsbNodeEnumerator } from "../services/UsbNodeAdapter";
import { parseLiveWorkerOpenUrlReply, parseLiveWorkerRequest } from "../../domain/backend/live/liveWorkerProtocol";
import {
  parseUsbWorkerRequest,
  usbWorkerFailure,
  type UsbWorkerRequest,
  type UsbWorkerResponse,
} from "../../domain/backend/usb/workerProtocol";
import { LiveSessionWorker } from "./LiveSessionWorker";
import { OpenUrlBridge } from "./OpenUrlBridge";

class UnavailableUsbError extends Error {}

/** Implements the `handle` operation. */
async function handle(request: UsbWorkerRequest): Promise<UsbWorkerResponse> {
  const enumerator = await createUsbNodeEnumerator();
  if (enumerator === null) {
    throw new UnavailableUsbError(
      'The optional Node "usb" package is not installed. Install it and rebuild to use live USB detection.',
    );
  }
  const detected = await enumerator.listDevices();
  if (request.method === "devices") {
    return { id: request.id, ok: true, method: "devices", devices: devicesFromDetected(detected) };
  }
  return { id: request.id, ok: true, method: "detect", device: detectEditable(detected) };
}

/** Implements the `answer` helper in the USB hardware.worker module. */
async function answer(raw: unknown): Promise<UsbWorkerResponse> {
  const request = parseUsbWorkerRequest(raw);
  if (request === null) return usbWorkerFailure(0, "unknown", "BAD_REQUEST", "unknown USB worker request");
  try {
    return await handle(request);
  } catch (error) {
    if (error instanceof UnavailableUsbError) {
      return usbWorkerFailure(request.id, request.method, "USB_UNAVAILABLE", error.message);
    }
    return usbWorkerFailure(
      request.id,
      request.method,
      "USB_ERROR",
      error instanceof Error ? error.message : String(error),
    );
  }
}

const port = parentPort;
if (port === null) {
  throw new Error("the USB worker must run inside a worker thread");
}

const browser = new OpenUrlBridge({
  /** Forwards a browser-open request to the main thread. */
  post: (request) => port.postMessage(request),
});
const live = new LiveSessionWorker(browser, (event) => port.postMessage(event));

/** Implements the `dispatch` helper in the USB hardware.worker module. */
async function dispatch(raw: unknown): Promise<unknown> {
  const liveRequest = parseLiveWorkerRequest(raw);
  if (liveRequest !== null) return live.answer(liveRequest);
  return answer(raw);
}

port.on("message", (raw: unknown) => {
  const reply = parseLiveWorkerOpenUrlReply(raw);
  if (reply !== null && browser.handleReply(reply)) return;
  void dispatch(raw).then((response) => port.postMessage(response));
});
