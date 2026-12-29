// Pure WAV identity from floor_inventory.inspect_payload and nam_inventory's NAM profile checks.

import { sha256 } from "../session/sha256";

export const MAX_EXPORT_BYTES = 1024 * 1024;
const PEDAL_WORDS = 0x3f1cc000;

export interface PayloadIdentity {
  contentId: string;
  kind: "nam" | "pedal" | "ir";
}

export interface InspectPayloadOptions {
  nativeExport?: boolean;
}

export class PayloadError extends Error {
  /** Initializes the PayloadError instance and its dependencies. */
  constructor(message: string) {
    super(message);
    this.name = "PayloadError";
  }
}

/** Implements the `viewOf` helper in the floor inventory module. */
function viewOf(raw: Uint8Array): DataView {
  return new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
}

/** Implements the `textAt` helper in the floor inventory module. */
function textAt(raw: Uint8Array, offset: number): string {
  return String.fromCharCode(raw[offset] ?? 0, raw[offset + 1] ?? 0, raw[offset + 2] ?? 0, raw[offset + 3] ?? 0);
}

/** Checks whether the value is a NAM profile. */
export function isNamProfile(payload: Uint8Array): boolean {
  if (payload.length !== 8192) return false;
  const view = viewOf(payload);
  const first = view.getUint32(0, true);
  const second = view.getUint32(4, true);
  const channels = view.getUint32(8, true);
  const scale = view.getUint32(12, true);
  const weights = view.getUint32(16, true);
  return (
    first === 0x3f000000 &&
    second === 0xbf000000 &&
    channels === 0x40400000 &&
    (weights === 0x3fe9e000 || weights === PEDAL_WORDS) &&
    scale >= 0x3f800000 &&
    scale <= 0x42800000 &&
    (scale & 0x007fffff) === 0
  );
}

/** Checks whether the value is a pedal profile. */
export function isPedalProfile(payload: Uint8Array): boolean {
  return isNamProfile(payload) && viewOf(payload).getUint32(16, true) === PEDAL_WORDS;
}

interface Fmt {
  encoding: number;
  channels: number;
  rate: number;
  byteRate: number;
  align: number;
  bits: number;
}

/** Reads the fmt. */
function readFmt(view: DataView, offset: number): Fmt {
  return {
    encoding: view.getUint16(offset, true),
    channels: view.getUint16(offset + 2, true),
    rate: view.getUint32(offset + 4, true),
    byteRate: view.getUint32(offset + 8, true),
    align: view.getUint16(offset + 12, true),
    bits: view.getUint16(offset + 14, true),
  };
}

interface Chunks {
  fmt: Fmt | null;
  samples: Uint8Array | null;
}

/** Implements the `scanChunks` helper in the floor inventory module. */
function scanChunks(raw: Uint8Array, nativeExport: boolean): Chunks {
  const view = viewOf(raw);
  const out: Chunks = { fmt: null, samples: null };
  let pos = 12;
  while (pos < raw.length) {
    if (pos + 8 > raw.length) throw new PayloadError("Truncated chunk header");
    const name = textAt(raw, pos);
    const size = view.getUint32(pos + 4, true);
    pos += 8;
    const stop = pos + size;
    const unpadded = nativeExport && name === "LIST" && (size & 1) === 1 && stop === raw.length;
    if (stop + (size & 1) > raw.length && !unpadded) throw new PayloadError("Truncated chunk");
    readChunk(raw, view, name, pos, stop, size, out);
    pos = unpadded ? stop : stop + (size & 1);
  }
  return out;
}

/** Reads the chunk. */
function readChunk(
  raw: Uint8Array,
  view: DataView,
  name: string,
  start: number,
  stop: number,
  size: number,
  out: Chunks,
): void {
  if (name === "fmt ") {
    if (out.fmt !== null || size < 16) throw new PayloadError("Ambiguous WAV format");
    out.fmt = readFmt(view, start);
    return;
  }
  if (name === "data") {
    if (out.samples !== null) throw new PayloadError("Multiple data chunks");
    out.samples = raw.subarray(start, stop);
  }
}

/** Implements the `validFormat` helper in the floor inventory module. */
function validFormat(fmt: Fmt, samples: Uint8Array): boolean {
  return (
    (fmt.encoding === 1 || fmt.encoding === 3) &&
    fmt.channels >= 1 &&
    fmt.channels <= 32 &&
    fmt.rate >= 1 &&
    fmt.rate <= 768000 &&
    [8, 16, 24, 32].includes(fmt.bits) &&
    (fmt.encoding !== 3 || fmt.bits === 32) &&
    fmt.align === (fmt.channels * fmt.bits) / 8 &&
    fmt.byteRate === fmt.rate * fmt.align &&
    samples.length % fmt.align === 0
  );
}

/** Implements the `finiteFloatSamples` helper in the floor inventory module. */
function finiteFloatSamples(samples: Uint8Array): boolean {
  const view = viewOf(samples);
  for (let offset = 0; offset + 4 <= samples.length; offset += 4) {
    if (!Number.isFinite(view.getFloat32(offset, true))) return false;
  }
  return true;
}

/** Checks whether the value is a NAM wav. */
function isNamWav(fmt: Fmt, samples: Uint8Array): boolean {
  if (fmt.encoding !== 3) return false;
  if (!finiteFloatSamples(samples)) throw new PayloadError("Nonfinite samples");
  const looksNam =
    samples.length >= 8 && viewOf(samples).getFloat32(0, true) === 0.5 && viewOf(samples).getFloat32(4, true) === -0.5;
  const nam =
    fmt.encoding === 3 &&
    fmt.channels === 1 &&
    fmt.rate === 48000 &&
    fmt.byteRate === 192000 &&
    fmt.align === 4 &&
    fmt.bits === 32 &&
    isNamProfile(samples);
  if (looksNam && !nam) throw new PayloadError("Unrecognized NAM payload");
  return nam;
}

/** Implements the `packedFmt` helper in the floor inventory module. */
function packedFmt(fmt: Fmt): Uint8Array {
  const bytes = new Uint8Array(16);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, fmt.encoding, true);
  view.setUint16(2, fmt.channels, true);
  view.setUint32(4, fmt.rate, true);
  view.setUint32(8, fmt.byteRate, true);
  view.setUint16(12, fmt.align, true);
  view.setUint16(14, fmt.bits, true);
  return bytes;
}

/** Implements the `contentId` helper in the floor inventory module. */
function contentId(fmt: Fmt, samples: Uint8Array): string {
  const header = packedFmt(fmt);
  const combined = new Uint8Array(header.length + samples.length);
  combined.set(header);
  combined.set(samples, header.length);
  return sha256(combined);
}

/** Canonical WAV identity; metadata/container padding do not affect it. */
export function inspectPayload(raw: Uint8Array, options: InspectPayloadOptions = {}): PayloadIdentity {
  if (raw.length < 12 || raw.length > MAX_EXPORT_BYTES || textAt(raw, 0) !== "RIFF" || textAt(raw, 8) !== "WAVE") {
    throw new PayloadError("Not a bounded RIFF WAV");
  }
  const end = viewOf(raw).getUint32(4, true) + 8;
  if (end !== raw.length) throw new PayloadError("Truncated WAV or trailing bytes");
  const chunks = scanChunks(raw, options.nativeExport === true);
  if (chunks.fmt === null || chunks.samples === null || chunks.samples.length === 0) {
    throw new PayloadError("Missing format or samples");
  }
  if (!validFormat(chunks.fmt, chunks.samples)) throw new PayloadError("Unsupported WAV format");
  const nam = isNamWav(chunks.fmt, chunks.samples);
  return {
    contentId: contentId(chunks.fmt, chunks.samples),
    kind: nam ? (isPedalProfile(chunks.samples) ? "pedal" : "nam") : "ir",
  };
}
