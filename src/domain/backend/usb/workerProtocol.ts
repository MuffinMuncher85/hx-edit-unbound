// The typed request/response boundary between the main-process service and the USB worker.

import type { UsbDeviceInfo } from "./types";

export type UsbWorkerMethod = "devices" | "detect";

export type UsbWorkerRequest = { id: number; method: "devices" } | { id: number; method: "detect" };

export interface UsbWorkerError {
  code: string;
  message: string;
}

export type UsbWorkerResponse =
  | { id: number; ok: true; method: "devices"; devices: UsbDeviceInfo[] }
  | { id: number; ok: true; method: "detect"; device: UsbDeviceInfo | null }
  | { id: number; ok: false; method: string; error: UsbWorkerError };

/** Checks whether the value is a record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parses the USB worker request. */
export function parseUsbWorkerRequest(value: unknown): UsbWorkerRequest | null {
  if (!isRecord(value)) return null;
  const id = value.id;
  if (typeof id !== "number" || !Number.isInteger(id)) return null;
  if (value.method === "devices") return { id, method: "devices" };
  if (value.method === "detect") return { id, method: "detect" };
  return null;
}

/** Implements the `validDevice` helper in the worker protocol module. */
function validDevice(value: unknown): value is UsbDeviceInfo {
  if (!isRecord(value)) return false;
  return (
    typeof value.product === "number" &&
    typeof value.model === "string" &&
    typeof value.serial === "string" &&
    typeof value.editable === "boolean"
  );
}

/** Checks whether the value is a USB worker response. */
export function isUsbWorkerResponse(value: unknown): value is UsbWorkerResponse {
  if (!isRecord(value)) return false;
  if (typeof value.id !== "number" || typeof value.ok !== "boolean") return false;
  if (!value.ok) {
    return (
      typeof value.method === "string" &&
      isRecord(value.error) &&
      typeof value.error.code === "string" &&
      typeof value.error.message === "string"
    );
  }
  if (value.method === "devices") {
    return Array.isArray(value.devices) && value.devices.every(validDevice);
  }
  return value.method === "detect" && (value.device === null || validDevice(value.device));
}

/** Implements the `usbWorkerFailure` helper in the worker protocol module. */
export function usbWorkerFailure(id: number, method: string, code: string, message: string): UsbWorkerResponse {
  return { id, ok: false, method, error: { code, message } };
}
