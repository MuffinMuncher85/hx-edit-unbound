// Little-endian byte helpers for the Line 6 MessagePort framing.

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

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

export function uint16Le(value: number): Uint8Array {
  const bytes = new Uint8Array(2);
  view(bytes).setUint16(0, value, true);
  return bytes;
}

export function uint32Le(value: number): Uint8Array {
  const bytes = new Uint8Array(4);
  view(bytes).setUint32(0, value >>> 0, true);
  return bytes;
}

export function readUint16Le(bytes: Uint8Array, offset: number): number {
  return view(bytes).getUint16(offset, true);
}

export function readUint32Le(bytes: Uint8Array, offset: number): number {
  return view(bytes).getUint32(offset, true);
}

export function nowSeconds(): number {
  return Date.now() / 1000;
}

const sleepCell = new Int32Array(new SharedArrayBuffer(4));

export function sleepSeconds(seconds: number): void {
  if (seconds <= 0) return;
  Atomics.wait(sleepCell, 0, 0, Math.ceil(seconds * 1000));
}
