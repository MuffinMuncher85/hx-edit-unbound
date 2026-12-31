// Python-compatible JSON output for .hlx documents: sorted keys, indent 2, and floats keep their
// Python spelling (an integral float stays "1.0") because the wire values are float32.

import { isRecord } from "./wireMsgpack";

export class PyFloat {
  /** Initializes the PyFloat instance and its dependencies. */
  constructor(readonly value: number) {}
}

/** Implements the `exponentOf` helper in the HLX JSON module. */
function exponentOf(value: number): number {
  const text = value.toExponential();
  const at = text.indexOf("e");
  return Number(text.slice(at + 1));
}

/** Formats a number in scientific notation with a signed, two-digit exponent. */
function formatScientific(value: number, exponent: number): string {
  const text = value.toExponential();
  const mantissa = text.slice(0, text.indexOf("e"));
  const sign = exponent < 0 ? "-" : "+";
  const digits = String(Math.abs(exponent)).padStart(2, "0");
  return `${mantissa}e${sign}${digits}`;
}

/** Formats the fixed. */
function formatFixed(value: number): string {
  const text = value.toString();
  return text.includes(".") || text.includes("e") ? text : text + ".0";
}

/** Formats the python float. */
export function formatPythonFloat(value: number): string {
  if (Number.isNaN(value)) return "NaN";
  if (value === Infinity) return "Infinity";
  if (value === -Infinity) return "-Infinity";
  if (value === 0) return Object.is(value, -0) ? "-0.0" : "0.0";
  const sign = value < 0 ? "-" : "";
  const absolute = Math.abs(value);
  const exponent = exponentOf(absolute);
  if (exponent < -4 || exponent >= 16) {
    return sign + formatScientific(absolute, exponent);
  }
  return sign + formatFixed(absolute);
}

/** Writes the array. */
function writeArray(value: readonly unknown[], indent: number): string {
  if (value.length === 0) return "[]";
  const child = " ".repeat(indent + 2);
  const lines = value.map((item) => child + writeValue(item, indent + 2));
  return `[\n${lines.join(",\n")}\n${" ".repeat(indent)}]`;
}

/** Writes the object. */
function writeObject(value: Record<string, unknown>, indent: number): string {
  const keys = Object.keys(value).sort();
  if (keys.length === 0) return "{}";
  const child = " ".repeat(indent + 2);
  const lines = keys.map((key) => {
    const item = value[key];
    if (item === undefined) throw new Error(`cannot serialize ${key}: undefined`);
    return `${child}${JSON.stringify(key)}: ${writeValue(item, indent + 2)}`;
  });
  return `{\n${lines.join(",\n")}\n${" ".repeat(indent)}}`;
}

/** Writes the value. */
function writeValue(value: unknown, indent: number): string {
  if (value instanceof PyFloat) return formatPythonFloat(value.value);
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    return Number.isInteger(value) ? String(value) : formatPythonFloat(value);
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return writeArray(value, indent);
  if (isRecord(value)) return writeObject(value, indent);
  throw new Error("cannot serialize " + Object.prototype.toString.call(value));
}

/** Implements the `serializePythonJson` helper in the HLX JSON module. */
export function serializePythonJson(value: unknown): string {
  return writeValue(value, 0);
}
