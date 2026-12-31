// The Line 6 MessagePort transport header and the stream header: framing, padding and transfer parsing.

import { concatBytes, uint32Le } from "./binary";
import { ProtocolError } from "./errors";
import type { TransportMessage } from "./types";

/** Implements the `transportHeader` helper in the wire module. */
export function transportHeader(
  kind: number,
  length: number,
  source: number,
  destination: number,
  version = 2,
): Uint8Array {
  const word0 = ((kind & 0xf) << 28) | ((version & 3) << 26) | (length & 0xffff);
  const word1 = (source & 0xffff) | ((destination & 0xffff) << 16);
  return concatBytes(uint32Le(word0), uint32Le(word1));
}

/** Implements the `streamHeader` helper in the wire module. */
export function streamHeader(flags: number, sequence: number, window: number): Uint8Array {
  const word2 = ((flags & 0xff) << 24) | ((sequence & 0xff) << 8);
  return concatBytes(uint32Le(word2), uint32Le(window));
}

/** Implements the `padded` helper in the wire module. */
export function padded(data: Uint8Array): Uint8Array {
  const remainder = data.length % 4;
  if (remainder === 0) return data;
  return concatBytes(data, new Uint8Array(4 - remainder));
}

/** Implements the `messageHeader` helper in the wire module. */
function messageHeader(
  buf: Uint8Array,
  offset: number,
): { kind: number; version: number; length: number; word1: number } {
  const word0 = uint32LeValue(buf, offset);
  return {
    kind: word0 >>> 28,
    version: (word0 >>> 26) & 3,
    length: word0 & 0xffff,
    word1: uint32LeValue(buf, offset + 4),
  };
}

/** Returns the uint32 le value. */
function uint32LeValue(buf: Uint8Array, offset: number): number {
  return (buf[offset]! | (buf[offset + 1]! << 8) | (buf[offset + 2]! << 16) | (buf[offset + 3]! << 24)) >>> 0;
}

/** Implements the `uint32At` helper in the wire module. */
function uint32At(buf: Uint8Array, offset: number): number {
  return uint32LeValue(buf, offset);
}

/** Returns the base message. */
function baseMessage(buf: Uint8Array, offset: number): TransportMessage {
  const header = messageHeader(buf, offset);
  return {
    type: header.kind,
    version: header.version,
    source: header.word1 & 0xffff,
    destination: header.word1 >>> 16,
    flags: null,
    sequence: 0,
    window: 0,
    data: new Uint8Array(0),
    mtu: 0,
  };
}

/** Reads the body. */
function readBody(buf: Uint8Array, offset: number, length: number): Uint8Array {
  if (offset + 8 + length > buf.length) throw new ProtocolError("truncated message at " + offset);
  return buf.subarray(offset + 8, offset + 8 + length);
}

/** Creates a copy with stream fields. */
function withStreamFields(message: TransportMessage, body: Uint8Array, at: number): TransportMessage {
  if (body.length - at < 8) return message;
  const word2 = uint32At(body, at);
  const word3 = uint32At(body, at + 4);
  return {
    ...message,
    flags: word2 >>> 24,
    sequence: (word2 >>> 8) & 0xff,
    window: word3,
    data: body.subarray(at + 8),
  };
}

/** Parses the one. */
function parseOne(buf: Uint8Array, offset: number): { message: TransportMessage; next: number } {
  const header = messageHeader(buf, offset);
  const body = readBody(buf, offset, header.length);
  let message = baseMessage(buf, offset);
  let at = 0;
  if (message.type === 2) {
    if (body.length < 4) throw new ProtocolError("SYN without an mtu word");
    message = { ...message, mtu: uint32At(body, 0) >>> 16 };
    at = 4;
  }
  message = withStreamFields(message, body, at);
  return { message, next: offset + ((8 + header.length + 3) & ~3) };
}

/** Parses the messages. */
export function parseMessages(buf: Uint8Array): TransportMessage[] {
  const messages: TransportMessage[] = [];
  let offset = 0;
  while (offset + 8 <= buf.length) {
    const { message, next } = parseOne(buf, offset);
    messages.push(message);
    offset = next;
  }
  return messages;
}
