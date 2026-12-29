// Pure device-enumeration shapes: the Line 6 units the app can see and the one editable Helix.

import { PRODUCTS } from "./constants";
import type { UsbDetectedDevice, UsbDeviceInfo } from "./types";

/** Implements the `deviceInfo` helper in the device module. */
export function deviceInfo(product: number, serial: string): UsbDeviceInfo {
  return {
    product,
    model: PRODUCTS[product] ?? "Line 6 device",
    serial: String(serial ?? "").trim(),
    editable: Object.prototype.hasOwnProperty.call(PRODUCTS, product),
  };
}

/** Implements the `devicesFromDetected` helper in the device module. */
export function devicesFromDetected(found: readonly UsbDetectedDevice[]): UsbDeviceInfo[] {
  return found.map((device) => deviceInfo(device.product, device.serial));
}

/** Detects the editable device. */
export function detectEditableDevice(devices: readonly UsbDeviceInfo[]): UsbDeviceInfo | null {
  const editable = devices.filter((device) => device.editable);
  return editable.length === 1 ? editable[0]! : null;
}

/** Detects the editable. */
export function detectEditable(found: readonly UsbDetectedDevice[]): UsbDeviceInfo | null {
  return detectEditableDevice(devicesFromDetected(found));
}

/** Checks whether the value is a editable product. */
export function isEditableProduct(product: number): boolean {
  return Object.prototype.hasOwnProperty.call(PRODUCTS, product);
}

export interface UsbDeviceEnumerator {
  listDevices(): Promise<UsbDetectedDevice[]>;
}
