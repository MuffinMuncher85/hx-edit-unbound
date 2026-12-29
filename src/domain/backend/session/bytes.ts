// Small byte helpers for demo imports and exports, kept free of Node and DOM globals.

import { cloneValue } from "../catalog/catalogRecord";
import type { UnknownRecord } from "../library/types";

/** Implements the `clone` operation. */
export function clone<T>(value: T): T {
  return cloneValue(value);
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** Implements the `base64Encode` helper in the bytes module. */
export function base64Encode(data: Uint8Array): string {
  let out = "";
  for (let index = 0; index < data.length; index += 3) {
    const first = data[index] ?? 0;
    const second = data[index + 1] ?? 0;
    const third = data[index + 2] ?? 0;
    out += BASE64[first >> 2] ?? "";
    out += BASE64[((first & 3) << 4) | (second >> 4)] ?? "";
    out += index + 1 < data.length ? (BASE64[((second & 15) << 2) | (third >> 6)] ?? "") : "=";
    out += index + 2 < data.length ? (BASE64[third & 63] ?? "") : "=";
  }
  return out;
}

/** Implements the `base64Decode` helper in the bytes module. */
export function base64Decode(text: string): Uint8Array | null {
  if (!BASE64_PATTERN.test(text)) return null;
  const clean = text.replace(/=+$/, "");
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const character of clean) {
    const value = BASE64.indexOf(character);
    if (value < 0) return null;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits < 8) continue;
    bits -= 8;
    out.push((buffer >> bits) & 0xff);
  }
  return Uint8Array.from(out);
}

/** Implements the `basename` helper in the bytes module. */
export function basename(filename: string): string {
  return filename.split(/[\\/]/).pop() ?? "";
}

/** Implements the `stemOf` helper in the bytes module. */
export function stemOf(filename: string): string {
  const base = basename(filename);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

/** Implements the `suffixOf` helper in the bytes module. */
export function suffixOf(filename: string): string {
  const base = basename(filename);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot).toLowerCase() : "";
}

/** Checks whether the value is a record value. */
export function isRecordValue(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Checks whether the value is a whole number. */
export function isWholeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

/** Checks whether the value is a finite number. */
export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Implements the `roundHalfEven` helper in the bytes module. */
export function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  if (Math.abs(value - floor - 0.5) < 1e-9) return floor % 2 === 0 ? floor : floor + 1;
  return Math.round(value);
}

/** Implements the `jsonClone` helper in the bytes module. */
export function jsonClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
