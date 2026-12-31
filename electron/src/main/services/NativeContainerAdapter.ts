// Reads and writes HX Edit's .hlx/.hls/.hlb containers from the host side, mirroring helix_native.py so the
// TypeScript demo can import and export native files without Python.

import path from "node:path";
import zlib from "node:zlib";

import { isRecord, type UnknownRecord } from "../../domain/backend/catalog";
import type { NativeContainer, NativeContainerPort } from "../../domain/backend";

const SCHEMAS: Readonly<Record<string, string>> = {
  ".hlx": "L6Preset",
  ".hls": "L6Setlist",
  ".hlb": "L6PresetBundle",
};
const CRC_TABLE = ((): Uint32Array => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[index] = value >>> 0;
  }
  return table;
})();

/** Implements the `crc32` helper in the native container adapter module. */
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Implements the `stemOf` helper in the native container adapter module. */
function stemOf(filename: string): string {
  return path.basename(filename, path.extname(filename));
}

/** Implements the `textOf` helper in the native container adapter module. */
function textOf(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("This is not a readable Helix container");
  }
}

/** Parses the JSON. */
function parseJson(text: string, errorMessage: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(errorMessage);
  }
}

/** Implements the `firstPresetOf` helper in the native container adapter module. */
function firstPresetOf(document: UnknownRecord): UnknownRecord | null {
  if (isRecord(document.tone) && isRecord(document.meta)) return document;
  if (Array.isArray(document.presets)) {
    return (
      document.presets.find((item): item is UnknownRecord => isRecord(item) && Object.keys(item).length > 0) ?? null
    );
  }
  if (!Array.isArray(document.setlists)) return null;
  for (const setlist of document.setlists) {
    if (!isRecord(setlist) || !Array.isArray(setlist.presets)) continue;
    const found = setlist.presets.find((item): item is UnknownRecord => isRecord(item) && Object.keys(item).length > 0);
    if (found) return found;
  }
  return null;
}

/** Implements the `nameOfPreset` helper in the native container adapter module. */
function nameOfPreset(preset: UnknownRecord): string {
  const meta = isRecord(preset.meta) ? preset.meta : {};
  return typeof meta.name === "string" ? meta.name : "";
}

/** Implements the `directContainer` helper in the native container adapter module. */
function directContainer(raw: unknown, filename: string): NativeContainer | null {
  if (!isRecord(raw) || "encoded_data" in raw) return null;
  if (raw.schema !== "L6Preset" || !isRecord(raw.data) || !isRecord(raw.data.tone)) return null;
  const wrapper: UnknownRecord = { ...raw };
  delete wrapper.data;
  const name = nameOfPreset(raw.data);
  return { payload: raw.data, wrapper, name: name || stemOf(filename) };
}

/** Implements the `encodedContainer` helper in the native container adapter module. */
function encodedContainer(raw: unknown, filename: string): NativeContainer {
  if (!isRecord(raw) || !("encoded_data" in raw)) {
    throw new Error("The Helix container has no encoded_data field");
  }
  const wrapper = raw;
  const encoding = wrapper.encoding;
  if (encoding !== undefined && encoding !== null && encoding !== "Base64" && encoding !== "base64") {
    throw new Error("Unsupported Helix container encoding");
  }
  const compression = isRecord(wrapper.compression) ? wrapper.compression : {};
  if (compression.type !== undefined && compression.type !== null && compression.type !== "zlib") {
    throw new Error("Unsupported Helix compression");
  }
  const encoded = String(wrapper.encoded_data);
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw new Error("The Helix data could not be decoded");
  const zipped = Buffer.from(encoded + "=".repeat((4 - (encoded.length % 4)) % 4), "base64");
  let payload: string;
  try {
    payload = (compression.type === "zlib" ? zlib.inflateSync(zipped) : zipped).toString("utf8");
  } catch {
    throw new Error("The Helix data could not be decoded");
  }
  const document = parseJson(payload, "The Helix data could not be decoded");
  if (!isRecord(document)) throw new Error("The decoded Helix document is not an object");
  const preset = firstPresetOf(document);
  return { payload: document, wrapper, name: preset ? nameOfPreset(preset) || stemOf(filename) : stemOf(filename) };
}

/** Implements the `containerSchema` helper in the native container adapter module. */
function containerSchema(suffix: string): string {
  return SCHEMAS[suffix.toLowerCase()] ?? "L6Setlist";
}

/** Implements the `wrapperVersion` helper in the native container adapter module. */
function wrapperVersion(wrapper: unknown): number {
  if (!isRecord(wrapper) || wrapper.version === undefined) return 2;
  const version = Number(wrapper.version);
  return Number.isFinite(version) ? Math.trunc(version) : 2;
}

/** Implements the `encodedWrapper` helper in the native container adapter module. */
function encodedWrapper(payload: UnknownRecord, wrapper: unknown, schema: string): Uint8Array {
  const payloadBytes = Buffer.from(JSON.stringify(payload), "utf8");
  const meta: UnknownRecord = isRecord(wrapper) && isRecord(wrapper.meta) ? { ...wrapper.meta } : {};
  if (meta.application === undefined) meta.application = "HX Edit";
  if (meta.name === undefined) meta.name = "export";
  const zipped = zlib.deflateSync(payloadBytes);
  const output = {
    compression: { crc32: crc32(payloadBytes), decompressed_size: payloadBytes.length, type: "zlib" },
    encoded_data: zipped.toString("base64"),
    encoding: "Base64",
    meta,
    schema,
    version: wrapperVersion(wrapper),
  };
  return Buffer.from(JSON.stringify(output), "utf8");
}

/** The native-container port backed by node:zlib; the caller supplies the bytes, not a temp file. */
export function createNativeContainerAdapter(): NativeContainerPort {
  return {
    /** Implements the `read` operation. */
    read(data: Uint8Array, filename: string): NativeContainer | null {
      if (!(path.extname(filename).toLowerCase() in SCHEMAS)) throw new Error("Expected .hlx, .hls or .hlb");
      const text = textOf(data).replace(/^\uFEFF/, "");
      const raw = parseJson(text, "This is not a readable Helix container");
      const direct = directContainer(raw, filename);
      if (direct) return direct;
      const decoded = encodedContainer(raw, filename);
      return firstPresetOf(decoded.payload) ? decoded : null;
    },
    /** Implements the `write` operation. */
    write(payload: UnknownRecord, wrapper: unknown, suffix: string, _name: string): Uint8Array {
      return encodedWrapper(payload, wrapper, containerSchema(suffix));
    },
  };
}
