import { describe, expect, it } from "vitest";

import {
  FloorUsbError,
  IrOperations,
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
  ProtocolError,
  UsbArgumentError,
  encodeIrSamples,
  irChecksum,
  mapGet,
  mapNumber,
  usbMap,
  type Channel,
  type UsbMap,
  type UsbValue,
} from "../../src/domain/backend/usb";

const BOOTSTRAP: [number, UsbValue][] = [
  [OP_END, usbMap()],
  [OP_LIST_SETLISTS, null],
  [
    OP_LIST_PRESETS,
    usbMap([
      [K_SETLIST, 0],
      [K_ARGS, 2],
    ]),
  ],
  [OP_READY, null],
  [OP_LIST_IRS, usbMap([[K_ARGS, 2]])],
  [OP_BEGIN, usbMap()],
];

type Answer = (command: number, params: UsbValue) => UsbValue | typeof PENDING;

class StubChannel {
  calls: [number, UsbValue][] = [];

  constructor(private readonly responder: Answer = () => null) {}

  request(command: number, params: UsbValue = null): UsbValue | typeof PENDING {
    this.calls.push([command, params]);
    return this.responder(command, params);
  }
}

function ir(channel: StubChannel, options: { pollSeconds?: number; waitSeconds?: number } = {}): IrOperations {
  return new IrOperations({
    channel: () => channel as unknown as Channel,
    timeout: 3,
    pollSeconds: options.pollSeconds ?? 0.001,
    waitSeconds: options.waitSeconds ?? 0.05,
  });
}

function asMap(value: UsbValue | undefined): UsbMap {
  if (!(value instanceof Map)) throw new Error("expected a map");
  return value;
}

function callsWithoutParams(channel: StubChannel): [number, UsbValue][] {
  return channel.calls;
}

class IrChannel extends StubChannel {
  slots: Map<number, string>;
  completeAfter: number;
  polls = 0;
  upload: UsbMap | null = null;
  cleared: number[] = [];
  private pending: { slot: number; name: string } | null = null;

  constructor(slots: Record<number, string> = {}, completeAfter = 1) {
    super();
    this.slots = new Map(Object.entries(slots).map(([key, value]) => [Number(key), value]));
    this.completeAfter = completeAfter;
  }

  override request(command: number, params: UsbValue = null): UsbValue | typeof PENDING {
    this.calls.push([command, params]);
    return this.answer(command, params);
  }

  private answer(command: number, params: UsbValue): UsbValue | typeof PENDING {
    if (command === OP_LIST_IRS) return this.listIrs();
    if (command === OP_UPLOAD_IR) {
      const map = asMap(params);
      this.upload = map;
      this.pending = {
        slot: mapNumber(map, K_IR_SLOT),
        name: String(map.get(K_NAME)).replace(/\0+$/, ""),
      };
      this.polls = 0;
      return PENDING;
    }
    if (command === OP_CLEAR_IR) {
      const slot = mapNumber(asMap(params), K_IR_SLOT);
      this.cleared.push(slot);
      this.slots.delete(slot);
    }
    return null;
  }

  private listIrs(): UsbValue {
    if (this.pending !== null) {
      this.polls++;
      if (this.polls >= this.completeAfter) {
        this.slots.set(this.pending.slot, this.pending.name);
        this.pending = null;
      }
    }
    if (this.slots.size === 0) return null;
    return Array.from(this.slots.entries())
      .sort(([a], [b]) => a - b)
      .map(([slot, name]) =>
        usbMap([
          [K_IR_SLOT, slot],
          [K_NAME, name],
        ]),
      );
  }
}

function irChannel(slots: Record<number, string> = {}, completeAfter = 1): IrChannel {
  return new IrChannel(slots, completeAfter);
}

describe("IrOperations control channel", () => {
  it("reads slot lists and refuses a malformed one", () => {
    const replies: UsbValue[] = [
      null,
      [
        usbMap([
          [K_IR_SLOT, 3],
          [K_NAME, "Cab"],
        ]),
        usbMap([
          [K_IR_SLOT, 0],
          [K_NAME, "Bass"],
        ]),
      ],
    ];
    const channel = new StubChannel(() => replies.shift() ?? null);
    const operations = ir(channel);
    expect(operations.slots()).toEqual([]);
    expect(operations.slots()).toEqual([
      [3, "Cab"],
      [0, "Bass"],
    ]);
    expect(channel.calls).toEqual([
      [OP_LIST_IRS, usbMap([[K_ARGS, 2]])],
      [OP_LIST_IRS, usbMap([[K_ARGS, 2]])],
    ]);
    const malformed = ir(new StubChannel(() => "not a list"));
    expect(() => malformed.slots()).toThrow(ProtocolError);
  });

  it("bootstraps before descriptors and never asks an empty slot", () => {
    const descriptors: UsbValue[] = [
      usbMap([
        [K_NAME, "Cab"],
        [K_IR_CHECKSUM, 4321],
      ]),
      usbMap([[K_NAME, "Cab"]]),
    ];
    const channel = new StubChannel((command) => {
      if (command === OP_LIST_IRS)
        return [
          usbMap([
            [K_IR_SLOT, 1],
            [K_NAME, "Cab"],
          ]),
        ];
      if (command === OP_IR_DESCRIPTOR) return descriptors.shift() ?? null;
      return null;
    });
    const operations = ir(channel);
    expect(operations.descriptor(1)).toEqual(["Cab", 4321]);
    expect(channel.calls.slice(0, 6)).toEqual(BOOTSTRAP);
    expect(channel.calls[6]).toEqual([OP_IR_DESCRIPTOR, usbMap([[K_IR_SLOT, 1]])]);
    expect(operations.descriptor(1)).toEqual(["Cab", null]);
    expect(operations.descriptor(9)).toBeNull();
    expect(channel.calls.filter(([command]) => command === OP_IR_DESCRIPTOR)).toHaveLength(2);
  });

  it("decodes samples, refuses malformed blobs and never asks an empty slot", () => {
    const blob = new Uint8Array([0, 0, 0, 63, 0, 0, 128, 62]);
    const channel = new StubChannel((command) => {
      if (command === OP_LIST_IRS)
        return [
          usbMap([
            [K_IR_SLOT, 2],
            [K_NAME, "Cab"],
          ]),
        ];
      if (command === OP_IR_SAMPLES) return blob;
      return null;
    });
    expect(ir(channel).samples(2)).toEqual([0.5, 0.25]);
    expect(ir(channel).samples(0)).toBeNull();
    const calls = channel.calls.filter(([command]) => command === OP_IR_SAMPLES);
    expect(calls).toEqual([
      [
        OP_IR_SAMPLES,
        usbMap([
          [K_IR_SLOT, 2],
          [K_ARGS, 2],
        ]),
      ],
    ]);
    const empty = new StubChannel(() => [
      usbMap([
        [K_IR_SLOT, 1],
        [K_NAME, "Cab"],
      ]),
    ]);
    expect(ir(empty).read(0)).toBeNull();
  });

  it("uploads with checksum, format, END and a deferred list poll", () => {
    const channel = irChannel({}, 2);
    const samples = [0.0, 0.5, -0.25, 1.0];
    ir(channel).upload(3, "Cab", samples);
    expect(channel.calls.slice(0, 6)).toEqual(BOOTSTRAP);
    const upload = channel.upload!;
    const blob = encodeIrSamples(samples);
    expect(Array.from(mapGet(upload, K_IR_SAMPLES) as Uint8Array)).toEqual(Array.from(blob));
    expect(mapNumber(upload, K_IR_CHECKSUM)).toBe(irChecksum(blob));
    expect(mapNumber(upload, K_IR_FORMAT_A)).toBe(1);
    expect(mapNumber(upload, K_IR_FORMAT_B)).toBe(2);
    expect(mapGet(upload, K_NAME)).toBe("Cab".padEnd(32, "\0"));
    const position = channel.calls.findIndex(([command]) => command === OP_UPLOAD_IR);
    expect(channel.calls[position + 1]).toEqual([OP_END, usbMap()]);
    expect(channel.calls[position + 2]?.[0]).toBe(OP_LIST_IRS);
    expect(channel.polls).toBe(2);
    expect(channel.slots.get(3)).toBe("Cab");
  });

  it("pads an IR rename to the fixed name field", () => {
    const channel = new StubChannel();
    ir(channel).rename(3, "Cab");
    expect(channel.calls.at(-1)).toEqual([
      OP_RENAME_IR,
      usbMap([
        [K_IR_SLOT, 3],
        [K_NAME, "Cab".padEnd(32, "\0")],
      ]),
    ]);
  });

  it.each([
    [1, 2],
    [1024, 2],
    [1025, 3],
    [2048, 3],
  ])("tracks the upload format code for %i samples", (count, code) => {
    const channel = irChannel();
    ir(channel).upload(0, "Cab", new Array(count).fill(0));
    expect(mapNumber(channel.upload!, K_IR_FORMAT_B)).toBe(code);
    expect((mapGet(channel.upload!, K_IR_SAMPLES) as Uint8Array).length).toBe(count * 4);
  });

  it("clears a same-named slot before replacing it and rejects invalid samples first", () => {
    const channel = irChannel({ 2: "Cab" });
    ir(channel).upload(2, "Cab ", [0.25]);
    const uploadAt = channel.calls.findIndex(([command]) => command === OP_UPLOAD_IR);
    const clearAt = channel.calls.findIndex(([command]) => command === OP_CLEAR_IR);
    expect(channel.cleared).toEqual([2]);
    expect(clearAt).toBeGreaterThanOrEqual(0);
    expect(clearAt).toBeLessThan(uploadAt);
    expect(channel.calls[clearAt]).toEqual([OP_CLEAR_IR, usbMap([[K_IR_SLOT, 2]])]);
    expect(channel.calls[clearAt + 1]).toEqual([OP_END, usbMap()]);
    expect(channel.calls.slice(0, uploadAt).filter(([command]) => command === OP_BEGIN)).toHaveLength(2);

    const untouched = irChannel({ 0: "Cab" });
    ir(untouched).upload(1, "Cab", [0.25]);
    expect(untouched.cleared).toEqual([]);

    const rejected = irChannel();
    for (const samples of [[], new Array(2049).fill(0), [Number.NaN], ["x"]]) {
      expect(() => ir(rejected).upload(0, "Cab", samples as number[])).toThrow(UsbArgumentError);
    }
    expect(rejected.calls).toEqual([]);
  });

  it("fails an upload that never shows its name after the wait", () => {
    const channel = irChannel({}, 1_000_000_000);
    expect(() => ir(channel, { pollSeconds: 0.001, waitSeconds: 0.01 }).upload(0, "Cab", [0.25])).toThrow(
      FloorUsbError,
    );
  });

  it("clears an IR slot with bootstrap, END and a relist", () => {
    const channel = irChannel({ 1: "Cab" });
    ir(channel).clear(1);
    expect(channel.calls.slice(0, 6)).toEqual(BOOTSTRAP);
    expect(channel.calls.slice(6)).toEqual([
      [OP_CLEAR_IR, usbMap([[K_IR_SLOT, 1]])],
      [OP_END, usbMap()],
      [OP_LIST_IRS, usbMap([[K_ARGS, 2]])],
    ]);
    expect(channel.cleared).toEqual([1]);
  });

  it.each([-1, 1.5, true, "1"])("rejects a non-slot value %j before any traffic", (slot) => {
    const channel = new StubChannel();
    const operations = ir(channel);
    for (const call of [
      () => operations.descriptor(slot as number),
      () => operations.samples(slot as number),
      () => operations.read(slot as number),
      () => operations.clear(slot as number),
    ]) {
      expect(call).toThrow(UsbArgumentError);
    }
    expect(() => operations.upload(slot as number, "Cab", [0])).toThrow(UsbArgumentError);
    expect(callsWithoutParams(channel)).toEqual([]);
  });
});
