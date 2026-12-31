// MessagePack writer for the blob codec. Numbers with a float marker are written as float32,
// matching Python msgpack's use_single_float; other integers use the shortest integer form.

import { type WireMap, floatMarks } from "./wireTypes";

const textEncoder = new TextEncoder();

class Writer {
  private buffer = new Uint8Array(256);
  private length = 0;

  /** Implements the `ensure` operation. */
  private ensure(count: number): void {
    if (this.length + count <= this.buffer.length) return;
    let size = this.buffer.length * 2;
    while (size < this.length + count) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buffer.subarray(0, this.length));
    this.buffer = next;
  }

  /** Writes the byte. */
  writeByte(value: number): void {
    this.ensure(1);
    this.buffer[this.length++] = value & 0xff;
  }

  /** Implements the `viewAt` helper in the wire encode module. */
  private viewAt(count: number): DataView {
    this.ensure(count);
    return new DataView(this.buffer.buffer, this.buffer.byteOffset, this.buffer.byteLength);
  }

  /** Writes the u16. */
  writeU16(value: number): void {
    this.viewAt(2).setUint16(this.length, value, false);
    this.length += 2;
  }

  /** Writes the u32. */
  writeU32(value: number): void {
    this.viewAt(4).setUint32(this.length, value, false);
    this.length += 4;
  }

  /** Writes the i16. */
  writeI16(value: number): void {
    this.viewAt(2).setInt16(this.length, value, false);
    this.length += 2;
  }

  /** Writes the i32. */
  writeI32(value: number): void {
    this.viewAt(4).setInt32(this.length, value, false);
    this.length += 4;
  }

  /** Writes the raw. */
  writeRaw(bytes: Uint8Array): void {
    this.ensure(bytes.length);
    this.buffer.set(bytes, this.length);
    this.length += bytes.length;
  }

  /** Writes the f32. */
  writeF32(value: number): void {
    this.viewAt(4).setFloat32(this.length, value, false);
    this.length += 4;
  }

  /** Writes the u64. */
  writeU64(value: bigint): void {
    this.viewAt(8).setBigUint64(this.length, value, false);
    this.length += 8;
  }

  /** Writes the i64. */
  writeI64(value: bigint): void {
    this.viewAt(8).setBigInt64(this.length, value, false);
    this.length += 8;
  }

  /** Implements the `finish` helper in the wire encode module. */
  finish(): Uint8Array {
    return this.buffer.slice(0, this.length);
  }
}

/** Writes the array header. */
function writeArrayHeader(writer: Writer, count: number): void {
  if (count < 16) {
    writer.writeByte(0x90 | count);
    return;
  }
  if (count < 0x10000) {
    writer.writeByte(0xdc);
    writer.writeU16(count);
    return;
  }
  writer.writeByte(0xdd);
  writer.writeU32(count);
}

/** Writes the map header. */
function writeMapHeader(writer: Writer, count: number): void {
  if (count < 16) {
    writer.writeByte(0x80 | count);
    return;
  }
  if (count < 0x10000) {
    writer.writeByte(0xde);
    writer.writeU16(count);
    return;
  }
  writer.writeByte(0xdf);
  writer.writeU32(count);
}

/** Writes the string. */
function writeString(writer: Writer, value: string): void {
  const bytes = textEncoder.encode(value);
  const length = bytes.length;
  if (length < 32) writer.writeByte(0xa0 | length);
  else if (length < 0x100) {
    writer.writeByte(0xd9);
    writer.writeByte(length);
  } else if (length < 0x10000) {
    writer.writeByte(0xda);
    writer.writeU16(length);
  } else {
    writer.writeByte(0xdb);
    writer.writeU32(length);
  }
  writer.writeRaw(bytes);
}

/** Writes the binary. */
function writeBinary(writer: Writer, value: Uint8Array): void {
  const length = value.length;
  if (length < 0x100) {
    writer.writeByte(0xc4);
    writer.writeByte(length);
  } else if (length < 0x10000) {
    writer.writeByte(0xc5);
    writer.writeU16(length);
  } else {
    writer.writeByte(0xc6);
    writer.writeU32(length);
  }
  writer.writeRaw(value);
}

/** Writes the integer. */
function writeInteger(writer: Writer, value: number): void {
  if (value >= 0) {
    writePositiveInteger(writer, value);
    return;
  }
  if (value >= -32) writer.writeByte(0x100 + value);
  else if (value >= -0x80) {
    writer.writeByte(0xd0);
    writer.writeByte(value & 0xff);
  } else if (value >= -0x8000) {
    writer.writeByte(0xd1);
    writer.writeI16(value);
  } else if (value >= -0x80000000) {
    writer.writeByte(0xd2);
    writer.writeI32(value);
  } else {
    writer.writeByte(0xd3);
    writer.writeI64(BigInt(value));
  }
}

/** Writes the positive integer. */
function writePositiveInteger(writer: Writer, value: number): void {
  if (value < 0x80) writer.writeByte(value);
  else if (value < 0x100) {
    writer.writeByte(0xcc);
    writer.writeByte(value);
  } else if (value < 0x10000) {
    writer.writeByte(0xcd);
    writer.writeU16(value);
  } else if (value < 0x100000000) {
    writer.writeByte(0xce);
    writer.writeU32(value);
  } else {
    writer.writeByte(0xcf);
    writer.writeU64(BigInt(value));
  }
}

/** Writes the number. */
function writeNumber(writer: Writer, value: number, forceFloat: boolean): void {
  if (forceFloat) {
    writer.writeByte(0xca);
    writer.writeF32(value);
    return;
  }
  if (Number.isSafeInteger(value)) {
    writeInteger(writer, value);
    return;
  }
  writer.writeByte(0xca);
  writer.writeF32(value);
}

/** Writes the array. */
function writeArray(writer: Writer, value: unknown[]): void {
  writeArrayHeader(writer, value.length);
  const marks = floatMarks(value);
  value.forEach((item, index) => {
    writeValue(writer, item, marks?.has(index) === true);
  });
}

/** Writes the map. */
function writeMap(writer: Writer, value: WireMap): void {
  writeMapHeader(writer, value.size);
  const marks = floatMarks(value);
  for (const [key, item] of value) {
    writeValue(writer, key, false);
    writeValue(writer, item, marks?.has(key) === true);
  }
}

/** Writes the value. */
function writeValue(writer: Writer, value: unknown, forceFloat: boolean): void {
  if (value === null || value === undefined) {
    writer.writeByte(0xc0);
    return;
  }
  if (typeof value === "boolean") {
    writer.writeByte(value ? 0xc3 : 0xc2);
    return;
  }
  if (typeof value === "number") {
    writeNumber(writer, value, forceFloat);
    return;
  }
  if (typeof value === "string") {
    writeString(writer, value);
    return;
  }
  if (value instanceof Uint8Array) {
    writeBinary(writer, value);
    return;
  }
  if (Array.isArray(value)) {
    writeArray(writer, value);
    return;
  }
  if (value instanceof Map) {
    writeMap(writer, value as WireMap);
    return;
  }
  throw new Error("cannot encode " + Object.prototype.toString.call(value));
}

/** Encodes the message pack. */
export function encodeMessagePack(value: unknown): Uint8Array {
  const writer = new Writer();
  writeValue(writer, value, false);
  return writer.finish();
}
