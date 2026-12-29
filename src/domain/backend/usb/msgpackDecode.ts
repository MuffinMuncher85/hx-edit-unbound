// MessagePack reader for the USB link. Like Python msgpack.unpackb(..., raw=True), every string and
// binary value decodes to raw bytes; map keys stay the integer keys the editor service uses.

import { ProtocolError } from "./errors";
import type { UsbMap, UsbValue } from "./types";

class Reader {
  private readonly bytes: Uint8Array;
  private readonly view: DataView;
  private offset = 0;

  /** Initializes the Reader instance and its dependencies. */
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  /** Returns the remaining value. */
  get remaining(): number {
    return this.bytes.length - this.offset;
  }

  /** Implements the `need` helper in the msgpack decode module. */
  private need(count: number): void {
    if (this.offset + count > this.bytes.length) throw new ProtocolError("incomplete MessagePack data");
  }

  /** Implements the `u8` helper in the msgpack decode module. */
  private u8(): number {
    this.need(1);
    return this.bytes[this.offset++]!;
  }

  /** Implements the `u16` helper in the msgpack decode module. */
  private u16(): number {
    this.need(2);
    const value = this.view.getUint16(this.offset, false);
    this.offset += 2;
    return value;
  }

  /** Implements the `u32` helper in the msgpack decode module. */
  private u32(): number {
    this.need(4);
    const value = this.view.getUint32(this.offset, false);
    this.offset += 4;
    return value;
  }

  /** Implements the `slice` helper in the msgpack decode module. */
  private slice(length: number): Uint8Array {
    this.need(length);
    const value = this.bytes.slice(this.offset, this.offset + length);
    this.offset += length;
    return value;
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
    const read =
      size === 1
        ? () => this.view.getInt8(this.offset)
        : size === 2
          ? () => this.view.getInt16(this.offset, false)
          : () => this.view.getInt32(this.offset, false);
    const value = read();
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

  /** Reads the array. */
  private readArray(count: number): UsbValue[] {
    const items: UsbValue[] = [];
    for (let index = 0; index < count; index++) items.push(this.readValue());
    return items;
  }

  /** Reads the map. */
  private readMap(count: number): UsbMap {
    const map: UsbMap = new Map();
    for (let index = 0; index < count; index++) {
      const key = this.readValue();
      map.set(key, this.readValue());
    }
    return map;
  }

  /** Reads the string or binary. */
  private readStringOrBinary(head: number): Uint8Array {
    if (head === 0xc4) return this.slice(this.u8());
    if (head === 0xc5) return this.slice(this.u16());
    if (head === 0xc6) return this.slice(this.u32());
    if (head === 0xd9) return this.slice(this.u8());
    if (head === 0xda) return this.slice(this.u16());
    if (head === 0xdb) return this.slice(this.u32());
    if (head >= 0xa0 && head <= 0xbf) return this.slice(head & 0x1f);
    throw new ProtocolError("unsupported MessagePack type 0x" + head.toString(16));
  }

  /** Reads the tagged. */
  private readTagged(head: number): UsbValue {
    if (head === 0xc0) return null;
    if (head === 0xc2) return false;
    if (head === 0xc3) return true;
    if (head === 0xca) return this.readFloat(4);
    if (head === 0xcb) return this.readFloat(8);
    if (head === 0xcc) return this.u8();
    if (head === 0xcd) return this.u16();
    if (head === 0xce) return this.u32();
    if (head === 0xcf) return this.readBigInt(false);
    if (head === 0xd0) return this.readSigned(1);
    if (head === 0xd1) return this.readSigned(2);
    if (head === 0xd2) return this.readSigned(4);
    if (head === 0xd3) return this.readBigInt(true);
    if (head === 0xdc) return this.readArray(this.u16());
    if (head === 0xdd) return this.readArray(this.u32());
    if (head === 0xde) return this.readMap(this.u16());
    if (head === 0xdf) return this.readMap(this.u32());
    return this.readStringOrBinary(head);
  }

  /** Reads the value. */
  readValue(): UsbValue {
    const head = this.u8();
    if (head <= 0x7f) return head;
    if (head >= 0xe0) return head - 0x100;
    if (head >= 0x80 && head <= 0x8f) return this.readMap(head & 0x0f);
    if (head >= 0x90 && head <= 0x9f) return this.readArray(head & 0x0f);
    return this.readTagged(head);
  }
}

/** Decodes the USB message pack. */
export function decodeUsbMessagePack(bytes: Uint8Array): UsbValue {
  const reader = new Reader(bytes);
  const value = reader.readValue();
  if (reader.remaining > 0) throw new ProtocolError("trailing bytes after a MessagePack value");
  return value;
}
