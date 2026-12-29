// Little-endian byte helpers for the Line 6 MessagePort framing.

/** Concatenates byte arrays into a single buffer. */
export function concatBytes(...parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Implements the `view` helper in the binary module. */
function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** Implements the `uint16Le` helper in the binary module. */
export function uint16Le(value: number): Uint8Array {
  const bytes = new Uint8Array(2);
  view(bytes).setUint16(0, value, true);
  return bytes;
}

/** Implements the `uint32Le` helper in the binary module. */
export function uint32Le(value: number): Uint8Array {
  const bytes = new Uint8Array(4);
  view(bytes).setUint32(0, value >>> 0, true);
  return bytes;
}

/** Reads the uint16 le. */
export function readUint16Le(bytes: Uint8Array, offset: number): number {
  return view(bytes).getUint16(offset, true);
}

/** Reads the uint32 le. */
export function readUint32Le(bytes: Uint8Array, offset: number): number {
  return view(bytes).getUint32(offset, true);
}

/** Implements the `nowSeconds` helper in the binary module. */
export function nowSeconds(): number {
  return Date.now() / 1000;
}

const sleepCell = new Int32Array(new SharedArrayBuffer(4));

/** Implements the `sleepSeconds` helper in the binary module. */
export function sleepSeconds(seconds: number): void {
  if (seconds <= 0) return;
  Atomics.wait(sleepCell, 0, 0, Math.ceil(seconds * 1000));
}
