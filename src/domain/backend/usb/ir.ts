// User IR slot helpers: list decoding, the f32 sample blob, and its word-sum checksum.

import { IR_MAX_SAMPLES, K_IR_SLOT, K_NAME } from "./constants";
import { ProtocolError, UsbArgumentError } from "./errors";
import { irText } from "./names";
import { isUsbMap, mapGet, type UsbValue } from "./types";

export type IrSlot = [number, string];

/** Implements the `assertIrSlot` helper in the IR module. */
export function assertIrSlot(slot: unknown): number {
  if (typeof slot !== "number" || !Number.isInteger(slot) || slot < 0) {
    throw new UsbArgumentError("an impulse-response slot is a zero-based non-negative integer");
  }
  return slot;
}

/** Encodes the IR samples. */
export function encodeIrSamples(samples: readonly number[]): Uint8Array {
  if (samples.length === 0) throw new UsbArgumentError("an impulse response needs at least one sample");
  if (samples.length > IR_MAX_SAMPLES) {
    throw new UsbArgumentError("an impulse response holds at most " + IR_MAX_SAMPLES + " samples");
  }
  const bytes = new Uint8Array(samples.length * 4);
  const view = new DataView(bytes.buffer);
  samples.forEach((sample, index) => {
    if (typeof sample !== "number" || !Number.isFinite(sample) || !Number.isFinite(Math.fround(sample))) {
      throw new UsbArgumentError("an impulse response contains a non-finite sample");
    }
    view.setFloat32(index * 4, sample, true);
  });
  return bytes;
}

/** Decodes the IR samples. */
export function decodeIrSamples(blob: unknown): number[] {
  if (!(blob instanceof Uint8Array)) {
    throw new ProtocolError("the impulse response samples were not a binary blob");
  }
  if (blob.length === 0) throw new ProtocolError("the device returned an empty impulse response");
  if (blob.length % 4) throw new ProtocolError("the impulse response ends partway through an f32 sample");
  if (blob.length / 4 > IR_MAX_SAMPLES) {
    throw new ProtocolError("the device returned more than " + IR_MAX_SAMPLES + " impulse-response samples");
  }
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const samples: number[] = [];
  for (let index = 0; index < blob.length; index += 4) {
    const sample = view.getFloat32(index, true);
    if (!Number.isFinite(sample)) {
      throw new ProtocolError("the device returned a non-finite impulse-response sample");
    }
    samples.push(sample);
  }
  return samples;
}

/** Implements the `irChecksum` helper in the IR module. */
export function irChecksum(blob: Uint8Array): number {
  const words = Math.floor(blob.length / 4);
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  let sum = 0;
  for (let index = 0; index < words; index++) sum = (sum + view.getUint32(index * 4, true)) >>> 0;
  return sum;
}

/** Implements the `irListEntry` helper in the IR module. */
function irListEntry(entry: UsbValue, position: number): IrSlot {
  if (!isUsbMap(entry)) throw new ProtocolError("IR list entry " + position + " is not a map");
  const slot = mapGet(entry, K_IR_SLOT);
  if (typeof slot !== "number" || !Number.isInteger(slot) || slot < 0) {
    throw new ProtocolError("IR list entry " + position + " has an invalid slot");
  }
  const name = irText(mapGet(entry, K_NAME));
  if (name === null) throw new ProtocolError("IR list entry " + position + " has no name");
  return [slot, name];
}

/** Decodes the IR list. */
export function decodeIrList(reply: UsbValue): IrSlot[] {
  if (reply === null) return [];
  if (!Array.isArray(reply)) throw new ProtocolError("the impulse-response list reply was not a list");
  const slots: IrSlot[] = [];
  const seen = new Set<number>();
  reply.forEach((entry, position) => {
    const [slot, name] = irListEntry(entry, position);
    if (seen.has(slot)) throw new ProtocolError("IR list has a duplicate slot " + slot);
    seen.add(slot);
    slots.push([slot, name]);
  });
  return slots;
}

/** Checks whether two values refer to the same IR name. */
export function sameIrName(left: string, right: string): boolean {
  return left.trim() === right.trim();
}
