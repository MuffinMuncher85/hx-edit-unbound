// MessagePack reader for the Helix blob: integer map keys stay keys and decoded floats are
// marked so an unchanged value keeps its float32 wire type on the way back out.

import { markFloatKeys, type WireMap } from "./wireTypes";

export { asArray, asMap, isRecord, markFloatKeys } from "./wireTypes";
export type { WireMap, WireValue } from "./wireTypes";
export { encodeMessagePack } from "./wireEncode";

const textDecoder = new TextDecoder();

class Reader {
  private readonly bytes: Uint8Array;
  private readonly view: DataView;
  private offset: number;

  /** Initializes the Reader instance and its dependencies. */
  constructor(bytes: Uint8Array, offset: number) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.offset = offset;
  }

  /** Implements the `end` helper in the wire msgpack module. */
  end(): number {
    return this.offset;
  }

  /** Implements the `need` helper in the wire msgpack module. */
  private need(count: number): void {
    if (this.offset + count > this.bytes.length) throw new Error("incomplete MessagePack data");
  }

  /** Implements the `u8` helper in the wire msgpack module. */
  private u8(): number {
    this.need(1);
    return this.bytes[this.offset++]!;
  }

  /** Implements the `u16` helper in the wire msgpack module. */
  private u16(): number {
    this.need(2);
    const value = this.view.getUint16(this.offset, false);
    this.offset += 2;
    return value;
  }

  /** Implements the `u32` helper in the wire msgpack module. */
  private u32(): number {
    this.need(4);
    const value = this.view.getUint32(this.offset, false);
    this.offset += 4;
    return value;
  }

  /** Reads the value. */
  readValue(): { value: unknown; isFloat: boolean } {
    const head = this.u8();
    if (head <= 0x7f) return { value: head, isFloat: false };
    if (head >= 0xe0) return { value: head - 0x100, isFloat: false };
    if (head >= 0x80 && head <= 0x8f) return { value: this.readMap(head & 0x0f), isFloat: false };
    if (head >= 0x90 && head <= 0x9f) return { value: this.readArray(head & 0x0f), isFloat: false };
    if (head >= 0xa0 && head <= 0xbf) return { value: this.readString(head & 0x1f), isFloat: false };
    return this.readTagged(head);
  }

  /** Reads the tagged. */
  private readTagged(head: number): { value: unknown; isFloat: boolean } {
    if (head === 0xc0) return { value: null, isFloat: false };
    if (head === 0xc2) return { value: false, isFloat: false };
    if (head === 0xc3) return { value: true, isFloat: false };
    if (head === 0xca) return { value: this.readFloat(4), isFloat: true };
    if (head === 0xcb) return { value: this.readFloat(8), isFloat: true };
    if (head === 0xcc) return { value: this.u8(), isFloat: false };
    if (head === 0xcd) return { value: this.u16(), isFloat: false };
    if (head === 0xce) return { value: this.u32(), isFloat: false };
    if (head === 0xcf) return { value: this.readBigInt(false), isFloat: false };
    if (head === 0xd0) return { value: this.readSigned(1), isFloat: false };
    if (head === 0xd1) return { value: this.readSigned(2), isFloat: false };
    if (head === 0xd2) return { value: this.readSigned(4), isFloat: false };
    if (head === 0xd3) return { value: this.readBigInt(true), isFloat: false };
    if (head === 0xd9) return { value: this.readString(this.u8()), isFloat: false };
    if (head === 0xda) return { value: this.readString(this.u16()), isFloat: false };
    if (head === 0xdb) return { value: this.readString(this.u32()), isFloat: false };
    if (head === 0xdc) return { value: this.readArray(this.u16()), isFloat: false };
    if (head === 0xdd) return { value: this.readArray(this.u32()), isFloat: false };
    if (head === 0xde) return { value: this.readMap(this.u16()), isFloat: false };
    if (head === 0xdf) return { value: this.readMap(this.u32()), isFloat: false };
    return this.readBinary(head);
  }

  /** Reads the binary. */
  private readBinary(head: number): { value: unknown; isFloat: boolean } {
    if (head === 0xc4) return { value: this.readBytes(this.u8()), isFloat: false };
    if (head === 0xc5) return { value: this.readBytes(this.u16()), isFloat: false };
    if (head === 0xc6) return { value: this.readBytes(this.u32()), isFloat: false };
    throw new Error("unsupported MessagePack type 0x" + head.toString(16));
  }

  /** Reads the bytes. */
  private readBytes(length: number): Uint8Array {
    this.need(length);
    const value = this.bytes.slice(this.offset, this.offset + length);
    this.offset += length;
    return value;
  }

  /** Reads the string. */
  private readString(length: number): string {
    return textDecoder.decode(this.readBytes(length));
  }

  /** Reads the array. */
  private readArray(count: number): unknown[] {
    const array: unknown[] = [];
    for (let index = 0; index < count; index++) {
      const item = this.readValue();
      array.push(item.value);
      if (item.isFloat) markFloatKeys(array, [index]);
    }
    return array;
  }

  /** Reads the map. */
  private readMap(count: number): WireMap {
    const map: WireMap = new Map();
    for (let index = 0; index < count; index++) {
      const key = this.readValue().value;
      const value = this.readValue();
      map.set(key, value.value);
      if (value.isFloat) markFloatKeys(map, [key]);
    }
    return map;
  }

  /** Reads the float. */
  private readFloat(size: 4 | 8): number {
    this.need(size);
    const value = size === 4 ? this.view.getFloat32(this.offset, false) : this.view.getFloat64(this.offset, false);
    this.offset += size;
    return value;
  }

  /** Reads the signed. */
  private readSigned(size: 1 | 2 | 4): number {
    this.need(size);
    const value =
      size === 1
        ? this.view.getInt8(this.offset)
        : size === 2
          ? this.view.getInt16(this.offset, false)
          : this.view.getInt32(this.offset, false);
    this.offset += size;
    return value;
  }

  /** Reads the big int. */
  private readBigInt(signed: boolean): number {
    this.need(8);
    const value = signed
      ? Number(this.view.getBigInt64(this.offset, false))
      : Number(this.view.getBigUint64(this.offset, false));
    this.offset += 8;
    return value;
  }
}

/** Decodes the message pack at. */
export function decodeMessagePackAt(bytes: Uint8Array, offset: number): { value: unknown; end: number } {
  const reader = new Reader(bytes, offset);
  const decoded = reader.readValue();
  return { value: decoded.value, end: reader.end() };
}

/** Decodes the message pack. */
export function decodeMessagePack(bytes: Uint8Array): unknown {
  return decodeMessagePackAt(bytes, 0).value;
}
