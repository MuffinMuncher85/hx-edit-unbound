// The user-IR control-channel operations, kept apart from the editor service's other commands.

import {
  IR_POLL_SECONDS,
  IR_WAIT_SECONDS,
  K_ARGS,
  K_IR_CHECKSUM,
  K_IR_FORMAT_A,
  K_IR_FORMAT_B,
  K_IR_SAMPLES,
  K_IR_SLOT,
  K_NAME,
  K_SETLIST,
  OP_BEGIN,
  OP_CLEAR_IR,
  OP_END,
  OP_IR_DESCRIPTOR,
  OP_IR_SAMPLES,
  OP_LIST_IRS,
  OP_LIST_PRESETS,
  OP_LIST_SETLISTS,
  OP_READY,
  OP_RENAME_IR,
  OP_UPLOAD_IR,
  PENDING,
  type Pending,
} from "./constants";
import type { Channel } from "./channel";
import { sleepSeconds } from "./binary";
import { FloorUsbError, ProtocolError, UsbArgumentError } from "./errors";
import { assertIrSlot, decodeIrList, decodeIrSamples, encodeIrSamples, irChecksum } from "./ir";
import { irText } from "./names";
import { isUsbMap, mapGet, usbMap, type UsbValue } from "./types";

export interface IrOperationsContext {
  channel(): Channel;
  timeout: number;
  pollSeconds?: number;
  waitSeconds?: number;
}

export interface UploadIrOptions {
  timeout?: number;
}

/** The Floor's IR name field is a fixed 32-byte, NUL-padded buffer. */
const IR_NAME_FIELD = 32;

/** Pads a name to the device's fixed-width field without retaining bytes from its previous occupant. */
function irNameField(name: string): string {
  return name.replace(/\0+$/, "").padEnd(IR_NAME_FIELD, "\0");
}

/** Compares a list name and a requested name after removing the field's trailing padding. */
function sameIrName(left: string, right: string): boolean {
  return left.replace(/\0+$/, "").trim() === right.replace(/\0+$/, "").trim();
}

/** Requires the value. */
function requireValue(reply: UsbValue | Pending, label: string): UsbValue {
  if (reply === PENDING) throw new ProtocolError(label + " was answered as pending");
  return reply;
}

export class IrOperations {
  private readonly pollSeconds: number;
  private readonly waitSeconds: number;

  /** Initializes the IrOperations instance and its dependencies. */
  constructor(private readonly context: IrOperationsContext) {
    this.pollSeconds = context.pollSeconds ?? IR_POLL_SECONDS;
    this.waitSeconds = context.waitSeconds ?? IR_WAIT_SECONDS;
  }

  /** Implements the `bootstrap` helper in the IR ops module. */
  private bootstrap(): [number, string][] {
    const channel = this.context.channel();
    channel.request(OP_END, usbMap());
    channel.request(OP_LIST_SETLISTS, null);
    channel.request(
      OP_LIST_PRESETS,
      usbMap([
        [K_SETLIST, 0],
        [K_ARGS, 2],
      ]),
    );
    channel.request(OP_READY, null);
    const reply = requireValue(channel.request(OP_LIST_IRS, usbMap([[K_ARGS, 2]])), "the IR list reply");
    channel.request(OP_BEGIN, usbMap());
    return decodeIrList(reply);
  }

  /** Implements the `wait` operation. */
  private wait(done: (slots: [number, string][]) => boolean): boolean {
    const deadline = Date.now() / 1000 + this.waitSeconds;
    for (;;) {
      if (done(this.slots())) return true;
      if (Date.now() / 1000 >= deadline) return false;
      sleepSeconds(Math.max(0, Math.min(this.pollSeconds, deadline - Date.now() / 1000)));
    }
  }

  /** Implements the `slots` helper in the IR ops module. */
  slots(): [number, string][] {
    const reply = requireValue(this.context.channel().request(OP_LIST_IRS, usbMap([[K_ARGS, 2]])), "the IR list reply");
    return decodeIrList(reply);
  }

  /** Implements the `descriptor` helper in the IR ops module. */
  descriptor(slot: number): [string, number | null] | null {
    const target = assertIrSlot(slot);
    const held = this.bootstrap();
    if (!held.some(([heldSlot]) => heldSlot === target)) return null;
    const reply = requireValue(
      this.context.channel().request(OP_IR_DESCRIPTOR, usbMap([[K_IR_SLOT, target]])),
      "the IR descriptor reply",
    );
    if (reply === null) return null;
    if (!isUsbMap(reply)) throw new ProtocolError("the impulse-response descriptor was not a map");
    const name = irText(mapGet(reply, K_NAME));
    if (name === null) return null;
    const checksum = mapGet(reply, K_IR_CHECKSUM);
    return [name, validChecksum(checksum) ? checksum : null];
  }

  /** Implements the `samples` helper in the IR ops module. */
  samples(slot: number): number[] | null {
    const target = assertIrSlot(slot);
    const held = this.bootstrap();
    if (!held.some(([heldSlot]) => heldSlot === target)) return null;
    const reply = this.context.channel().request(
      OP_IR_SAMPLES,
      usbMap([
        [K_IR_SLOT, target],
        [K_ARGS, 2],
      ]),
    );
    if (reply === null) throw new ProtocolError("the device returned no samples for a listed impulse-response slot");
    if (reply === PENDING) throw new ProtocolError("the IR sample reply was pending");
    return decodeIrSamples(reply);
  }

  /** Implements the `read` operation. */
  read(slot: number): [string, number[]] | null {
    const target = assertIrSlot(slot);
    const descriptor = this.descriptor(target);
    if (descriptor === null) return null;
    const samples = this.samples(target);
    if (samples === null) return null;
    return [descriptor[0], samples];
  }

  /** Implements the `upload` helper in the IR ops module. */
  upload(slot: number, name: string, samples: readonly number[], options: UploadIrOptions = {}): void {
    const target = assertIrSlot(slot);
    if (typeof name !== "string") throw new UsbArgumentError("an impulse-response name is a string");
    const blob = encodeIrSamples(samples);
    const code = blob.length / 4 <= 1024 ? 2 : 3;
    this.clearSameNamedSlot(target, name);
    const channel = this.context.channel();
    channel.request(
      OP_UPLOAD_IR,
      usbMap([
        [K_IR_SLOT, target],
        [K_IR_CHECKSUM, irChecksum(blob)],
        [K_NAME, irNameField(name)],
        [K_IR_FORMAT_A, 1],
        [K_IR_FORMAT_B, code],
        [123, false],
        [124, false],
        [125, 0],
        [K_IR_SAMPLES, blob],
      ]),
      { timeout: options.timeout ?? Math.max(this.context.timeout, 10) },
    );
    channel.request(OP_END, usbMap());
    const shown = this.wait((slots) =>
      slots.some(([heldSlot, heldName]) => heldSlot === target && sameIrName(heldName, name)),
    );
    if (!shown)
      throw new FloorUsbError("IR slot " + target + " did not show " + JSON.stringify(name) + " after the upload");
  }

  /** Clears the same named slot. */
  private clearSameNamedSlot(target: number, name: string): void {
    const held = this.bootstrap();
    const current = held.find(([heldSlot]) => heldSlot === target);
    if (current === undefined || !sameIrName(current[1], name)) return;
    const channel = this.context.channel();
    channel.request(OP_CLEAR_IR, usbMap([[K_IR_SLOT, target]]));
    channel.request(OP_END, usbMap());
    if (!this.wait((slots) => slots.every(([heldSlot]) => heldSlot !== target))) {
      throw new FloorUsbError("IR slot " + target + " did not empty before its replacement upload");
    }
    this.bootstrap();
  }

  /** Implements the `rename` helper in the IR ops module. */
  rename(slot: number, name: string): void {
    const target = assertIrSlot(slot);
    if (typeof name !== "string") throw new UsbArgumentError("an impulse-response name is a string");
    this.bootstrap();
    this.context.channel().request(
      OP_RENAME_IR,
      usbMap([
        [K_IR_SLOT, target],
        [K_NAME, irNameField(name)],
      ]),
    );
  }

  /** Implements the `clear` operation. */
  clear(slot: number): void {
    const target = assertIrSlot(slot);
    this.bootstrap();
    this.context.channel().request(OP_CLEAR_IR, usbMap([[K_IR_SLOT, target]]));
    this.context.channel().request(OP_END, usbMap());
    this.slots();
  }
}

/** Implements the `validChecksum` helper in the IR ops module. */
function validChecksum(value: UsbValue | undefined): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}
