// MessagePack writer for the USB link. It mirrors Python's msgpack.packb(..., use_bin_type=False,
// use_single_float=single_float): bytes go out as raw strings and floats are f32 only when asked.

import { UsbF32, type UsbValue } from "./types";

export interface EncodeOptions {
  singleFloat?: boolean;
}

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

  /** Returns the data view. */
  private dataView(count: number): DataView {
    this.ensure(count);
    return new DataView(this.buffer.buffer, this.buffer.byteOffset, this.buffer.byteLength);
  }

  /** Writes the byte. */
  writeByte(value: number): void {
    this.ensure(1);
    this.buffer[this.length++] = value & 0xff;
  }

  /** Writes the u16. */
  writeU16(value: number): void {
    this.dataView(2).setUint16(this.length, value, false);
    this.length += 2;
  }

  /** Writes the u32. */
  writeU32(value: number): void {
    this.dataView(4).setUint32(this.length, value >>> 0, false);
    this.length += 4;
  }

  /** Writes the i32. */
  writeI32(value: number): void {
    this.dataView(4).setInt32(this.length, value, false);
    this.length += 4;
  }

  /** Writes the u64. */
  writeU64(value: bigint): void {
    this.dataView(8).setBigUint64(this.length, value, false);
    this.length += 8;
  }

  /** Writes the i64. */
  writeI64(value: bigint): void {
    this.dataView(8).setBigInt64(this.length, value, false);
    this.length += 8;
  }

  /** Writes the f32. */
  writeF32(value: number): void {
    this.dataView(4).setFloat32(this.length, value, false);
    this.length += 4;
  }

  /** Writes the f64. */
  writeF64(value: number): void {
    this.dataView(8).setFloat64(this.length, value, false);
    this.length += 8;
  }

  /** Writes the raw. */
  writeRaw(bytes: Uint8Array): void {
    this.ensure(bytes.length);
    this.buffer.set(bytes, this.length);
    this.length += bytes.length;
  }

  /** Implements the `finish` helper in the msgpack encode module. */
  finish(): Uint8Array {
    return this.buffer.slice(0, this.length);
  }
}

/** Writes the array header. */
function writeArrayHeader(writer: Writer, count: number): void {
  if (count < 16) return writer.writeByte(0x90 | count);
  if (count < 0x10000) {
    writer.writeByte(0xdc);
    return writer.writeU16(count);
  }
  writer.writeByte(0xdd);
  writer.writeU32(count);
}

/** Writes the map header. */
function writeMapHeader(writer: Writer, count: number): void {
  if (count < 16) return writer.writeByte(0x80 | count);
  if (count < 0x10000) {
    writer.writeByte(0xde);
    return writer.writeU16(count);
  }
  writer.writeByte(0xdf);
  writer.writeU32(count);
}

/** Writes the raw string. */
function writeRawString(writer: Writer, bytes: Uint8Array): void {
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

const textEncoder = new TextEncoder();

/** Writes the positive integer. */
function writePositiveInteger(writer: Writer, value: number): void {
  if (value < 0x80) return writer.writeByte(value);
  if (value < 0x100) {
    writer.writeByte(0xcc);
    return writer.writeByte(value);
  }
  if (value < 0x10000) {
    writer.writeByte(0xcd);
    return writer.writeU16(value);
  }
  if (value < 0x100000000) {
    writer.writeByte(0xce);
    return writer.writeU32(value);
  }
  writer.writeByte(0xcf);
  writer.writeU64(BigInt(value));
}

/** Writes the integer. */
function writeInteger(writer: Writer, value: number): void {
  if (value >= 0) return writePositiveInteger(writer, value);
  if (value >= -32) return writer.writeByte(0x100 + value);
  if (value >= -0x80) {
    writer.writeByte(0xd0);
    return writer.writeByte(value & 0xff);
  }
  if (value >= -0x8000) {
    writer.writeByte(0xd1);
    return writer.writeU16(value & 0xffff);
  }
  if (value >= -0x80000000) {
    writer.writeByte(0xd2);
    return writer.writeI32(value);
  }
  writer.writeByte(0xd3);
  writer.writeI64(BigInt(value));
}

/** Writes the float. */
function writeFloat(writer: Writer, value: number, singleFloat: boolean): void {
  if (singleFloat) {
    writer.writeByte(0xca);
    return writer.writeF32(value);
  }
  writer.writeByte(0xcb);
  writer.writeF64(value);
}

/** Writes the number. */
function writeNumber(writer: Writer, value: number, singleFloat: boolean): void {
  if (Number.isSafeInteger(value)) return writeInteger(writer, value);
  writeFloat(writer, value, singleFloat);
}

/** Writes the array. */
function writeArray(writer: Writer, value: UsbValue[], singleFloat: boolean): void {
  writeArrayHeader(writer, value.length);
  for (const item of value) writeValue(writer, item, singleFloat);
}

/** Writes the map. */
function writeMap(writer: Writer, value: ReadonlyMap<unknown, UsbValue>, singleFloat: boolean): void {
  writeMapHeader(writer, value.size);
  for (const [key, item] of value) {
    writeValue(writer, key as UsbValue, false);
    writeValue(writer, item, singleFloat);
  }
}

/** Writes the value. */
function writeValue(writer: Writer, value: UsbValue | undefined, singleFloat: boolean): void {
  if (value === null || value === undefined) return writer.writeByte(0xc0);
  if (typeof value === "boolean") return writer.writeByte(value ? 0xc3 : 0xc2);
  if (value instanceof UsbF32) {
    writer.writeByte(0xca);
    return writer.writeF32(value.value);
  }
  if (typeof value === "number") return writeNumber(writer, value, singleFloat);
  if (typeof value === "string") return writeRawString(writer, textEncoder.encode(value));
  if (value instanceof Uint8Array) return writeRawString(writer, value);
  if (Array.isArray(value)) return writeArray(writer, value, singleFloat);
  if (value instanceof Map) return writeMap(writer, value as ReadonlyMap<unknown, UsbValue>, singleFloat);
  throw new Error("cannot encode USB MessagePack value");
}

/** Encodes the USB message pack. */
export function encodeUsbMessagePack(value: UsbValue, options: EncodeOptions = {}): Uint8Array {
  const writer = new Writer();
  writeValue(writer, value, options.singleFloat === true);
  return writer.finish();
}
