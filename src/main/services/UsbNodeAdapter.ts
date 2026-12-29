// Optional Node `usb` (libusb) adapter for device discovery. It is loaded dynamically: the app builds and
// runs without the native package, and only a live USB session would need it installed.

import { VID_LINE6 } from "../../domain/backend/usb/constants";
import type { UsbDeviceEnumerator } from "../../domain/backend/usb/device";
import type { UsbDetectedDevice as DetectedDevice } from "../../domain/backend/usb/types";

interface NodeUsbDescriptor {
  idVendor?: number;
  idProduct?: number;
  iSerialNumber?: number;
}

interface NodeUsbDevice {
  deviceDescriptor?: NodeUsbDescriptor;
  getStringDescriptor?: (index: number, callback: (error: unknown, value?: string) => void) => unknown;
}

interface NodeUsbApi {
  getDeviceList: () => NodeUsbDevice[];
}

const SERIAL_TIMEOUT_MS = 500;

/** Checks whether the value is a record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Implements the `asNodeUsbApi` helper in the USB node adapter module. */
function asNodeUsbApi(value: unknown): NodeUsbApi | null {
  if (!isRecord(value) || typeof value.getDeviceList !== "function") return null;
  return value as unknown as NodeUsbApi;
}

/** Implements the `unwrapModule` helper in the USB node adapter module. */
function unwrapModule(loaded: unknown): unknown {
  if (!isRecord(loaded)) return loaded;
  return "getDeviceList" in loaded ? loaded : loaded.default;
}

/** Loads the USB node module. */
export async function loadUsbNodeModule(): Promise<NodeUsbApi | null> {
  const packageName = "usb";
  try {
    const loaded: unknown = await import(packageName);
    return asNodeUsbApi(unwrapModule(loaded));
  } catch {
    return null;
  }
}

/** Reads the descriptor. */
function readDescriptor(index: number, device: NodeUsbDevice): Promise<string> {
  const reader = device.getStringDescriptor;
  if (reader === undefined) return Promise.resolve("");
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(""), SERIAL_TIMEOUT_MS);
    /** Implements the `finish` helper in the USB node adapter module. */
    const finish = (value: string): void => {
      clearTimeout(timer);
      resolve(value);
    };
    try {
      const result = reader.call(device, index, (error: unknown, value?: string) => {
        finish(error ? "" : (value ?? ""));
      });
      if (typeof result === "string") finish(result);
      else if (isRecord(result) && typeof result.then === "function") {
        void Promise.resolve(result).then((value) => finish(typeof value === "string" ? value : ""));
      }
    } catch {
      finish("");
    }
  });
}

/** Describes the device. */
async function describeDevice(device: NodeUsbDevice): Promise<DetectedDevice | null> {
  const descriptor = device.deviceDescriptor;
  if (descriptor === undefined || descriptor.idVendor !== VID_LINE6) return null;
  const product = descriptor.idProduct;
  if (typeof product !== "number") return null;
  const serial =
    typeof descriptor.iSerialNumber === "number" ? await readDescriptor(descriptor.iSerialNumber, device) : "";
  return { product, serial };
}

/** Lists the USB node devices. */
export async function listUsbNodeDevices(api: NodeUsbApi): Promise<DetectedDevice[]> {
  const found = await Promise.all(api.getDeviceList().map(describeDevice));
  return found.filter((device): device is DetectedDevice => device !== null);
}

/** Creates the USB node enumerator. */
export async function createUsbNodeEnumerator(): Promise<UsbDeviceEnumerator | null> {
  const api = await loadUsbNodeModule();
  if (api === null) return null;
  return {
    /** Lists connected USB devices through the loaded Node USB module. */
    listDevices: () => listUsbNodeDevices(api),
  };
}
