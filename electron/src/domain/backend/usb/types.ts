// MessagePack values as Line 6's MessagePort carries them. Decoded strings and binaries are both raw
// bytes, matching Python msgpack's raw=True: names and preset blobs are never decoded as text here.

export type UsbMap = Map<unknown, UsbValue>;

export type UsbValue = null | boolean | number | string | Uint8Array | UsbValue[] | UsbMap | UsbF32;

/** A number that must be sent as float32 even when it is a whole value. */
export class UsbF32 {
  /** Keeps the numeric value to encode. */
  constructor(readonly value: number) {}
}

export interface TransportMessage {
  type: number;
  version: number;
  source: number;
  destination: number;
  flags: number | null;
  sequence: number;
  window: number;
  data: Uint8Array;
  mtu: number;
}

export interface UsbDeviceInfo {
  product: number;
  model: string;
  serial: string;
  editable: boolean;
}

export interface UsbDetectedDevice {
  product: number;
  serial: string;
}

export type UsbTrace = (message: string) => void;

/** Implements the `usbMap` helper in the types module. */
export function usbMap(entries: readonly (readonly [UsbValue, UsbValue])[] = []): UsbMap {
  const map: UsbMap = new Map();
  for (const [key, value] of entries) map.set(key, value);
  return map;
}

/** Checks whether the value is a USB map. */
export function isUsbMap(value: unknown): value is UsbMap {
  return value instanceof Map;
}

/** Maps the get. */
export function mapGet(map: UsbMap, key: UsbValue): UsbValue | undefined {
  return map.get(key);
}

/** Maps the number. */
export function mapNumber(map: UsbMap, key: UsbValue, fallback = 0): number {
  const value = map.get(key);
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Maps the bool. */
export function mapBool(map: UsbMap, key: UsbValue, fallback = false): boolean {
  const value = map.get(key);
  return typeof value === "boolean" ? value : fallback;
}
