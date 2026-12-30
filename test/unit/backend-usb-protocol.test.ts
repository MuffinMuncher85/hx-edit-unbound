import { describe, expect, it } from "vitest";

import { UsbF32 } from "../../src/domain/backend/usb/types";

import {
  F_DATA,
  F_SYN,
  K_BLOCK,
  K_CMD,
  K_COMMIT,
  K_NAME,
  K_PARAM_INDEX,
  K_PARAMS,
  K_PATH,
  K_PBLOB,
  K_SEQ,
  K_VALUE,
  CMD_SET_PARAM,
  ProtocolError,
  UsbArgumentError,
  assertIrSlot,
  decodeIrList,
  decodeIrSamples,
  decodeName,
  decodeUsbMessagePack,
  detectEditable,
  devicesFromDetected,
  encodeIrSamples,
  encodeUsbMessagePack,
  irChecksum,
  mapGet,
  padded,
  parseMessages,
  streamHeader,
  transportHeader,
  usbMap,
  parseUsbWorkerRequest,
  isUsbWorkerResponse,
} from "../../src/domain/backend/usb";

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function fromHex(hex: string): Uint8Array {
  return Uint8Array.from(Buffer.from(hex, "hex"));
}

function hex(value: Uint8Array): string {
  return Buffer.from(value).toString("hex");
}

describe("Line 6 MessagePort framing parity", () => {
  it("matches the Python transport and stream headers byte for byte", () => {
    expect(hex(transportHeader(1, 21, 0x03ed, 0x1000))).toBe("15000018ed030010");
    expect(hex(transportHeader(2, 12, 0x03ed, 0x1000))).toBe("0c000028ed030010");
    expect(hex(streamHeader(F_DATA, 3, 0x1000))).toBe("0003000400100000");
    expect(hex(streamHeader(F_SYN, 0, 0))).toBe("0000000100000000");
    expect(hex(padded(bytes("abc")))).toBe("61626300");
  });

  it("splits one transfer into its messages and refuses a truncated one", () => {
    const body = new Uint8Array([...streamHeader(F_DATA, 3, 0x1000), ...bytes("hello")]);
    const syn = new Uint8Array([
      ...transportHeader(2, 12, 0x03ed, 0x1000),
      ...new Uint8Array([0, 0, 0, 2]),
      ...streamHeader(F_SYN, 0, 0),
    ]);
    const transfer = new Uint8Array([
      ...padded(new Uint8Array([...transportHeader(1, body.length, 0x03ed, 0x1000), ...body])),
      ...padded(syn),
    ]);
    const messages = parseMessages(transfer);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatchObject({
      flags: F_DATA,
      sequence: 3,
      source: 0x03ed,
      destination: 0x1000,
      data: bytes("hello"),
    });
    expect(messages[1]).toMatchObject({ type: 2, mtu: 512, flags: F_SYN, sequence: 0 });
    const truncated = new Uint8Array([...transportHeader(1, body.length + 12, 0x03ed, 0x1000), ...body]);
    expect(() => parseMessages(truncated)).toThrow(ProtocolError);
  });
});

describe("USB MessagePack parity with Python", () => {
  it("encodes the request shapes exactly as msgpack.packb(use_bin_type=False)", () => {
    const current = encodeUsbMessagePack(
      usbMap([
        [K_SEQ, 1],
        [K_CMD, 0x17],
        [K_PARAMS, usbMap()],
      ]),
    );
    expect(hex(current)).toBe("83660164176580");
    const editBuffer = encodeUsbMessagePack(
      usbMap([
        [K_SEQ, 2],
        [K_CMD, 0x15],
        [K_PARAMS, usbMap([[K_PBLOB, bytes("l6-helix\0payload")]])],
      ]),
    );
    expect(hex(editBuffer)).toBe("836602641565816eb06c362d68656c6978007061796c6f6164");
    const boolParam = encodeUsbMessagePack(
      usbMap([
        [K_SEQ, 3],
        [K_CMD, CMD_SET_PARAM],
        [
          K_PARAMS,
          usbMap([
            [K_BLOCK, 4],
            [K_COMMIT, true],
            [K_PATH, 0],
            [K_PARAM_INDEX, 2],
            [K_VALUE, true],
          ]),
        ],
      ]),
    );
    expect(hex(boolParam)).toBe("836603641e658562041dc31a001c0277c3");
    const intParam = encodeUsbMessagePack(
      usbMap([
        [K_SEQ, 4],
        [K_CMD, CMD_SET_PARAM],
        [
          K_PARAMS,
          usbMap([
            [K_BLOCK, 4],
            [K_COMMIT, true],
            [K_PATH, 0],
            [K_PARAM_INDEX, 2],
            [K_VALUE, 7],
          ]),
        ],
      ]),
    );
    expect(hex(intParam)).toBe("836604641e658562041dc31a001c027707");
    const floatParam = encodeUsbMessagePack(
      usbMap([
        [K_SEQ, 5],
        [K_CMD, CMD_SET_PARAM],
        [
          K_PARAMS,
          usbMap([
            [K_BLOCK, 4],
            [K_COMMIT, true],
            [K_PATH, 0],
            [K_PARAM_INDEX, 2],
            [K_VALUE, 0.5],
          ]),
        ],
      ]),
      { singleFloat: true },
    );
    expect(hex(floatParam)).toBe("836605641e658562041dc31a001c0277ca3f000000");
    const zeroKnob = encodeUsbMessagePack(
      usbMap([
        [K_SEQ, 6],
        [K_CMD, CMD_SET_PARAM],
        [K_PARAMS, usbMap([[K_VALUE, new UsbF32(0)]])],
      ]),
    );
    expect(hex(zeroKnob)).toBe("836606641e658177ca00000000");
  });

  it("decodes Python reply fixtures with raw strings and binary names", () => {
    const reply = decodeUsbMessagePack(fromHex("836601670068846b006c006dc40e555320446f75626c65204e726d0075c2"));
    if (!(reply instanceof Map)) throw new Error("expected a map");
    const result = mapGet(reply, 0x68);
    if (!(result instanceof Map)) throw new Error("expected a result map");
    expect(decodeName(mapGet(result, K_NAME))).toBe("US Double Nrm");
    const irReply = decodeUsbMessagePack(fromHex("836601670068928270036da34361628270006dc4054261737300"));
    if (!(irReply instanceof Map)) throw new Error("expected a map");
    expect(decodeIrList(mapGet(irReply, 0x68)!)).toEqual([
      [3, "Cab"],
      [0, "Bass"],
    ]);
  });
});

describe("impulse-response sample codec", () => {
  it("matches the Python f32 blob and checksum", () => {
    const blob = encodeIrSamples([0.0, 0.5, -0.25, 1.0]);
    expect(hex(blob)).toBe("000000000000003f000080be0000803f");
    expect(irChecksum(blob)).toBe(1023410176);
    expect(decodeIrSamples(blob)).toEqual([0.0, 0.5, -0.25, 1.0]);
  });

  it("rejects empty, oversized, malformed and non-finite samples", () => {
    expect(() => encodeIrSamples([])).toThrow(UsbArgumentError);
    expect(() => encodeIrSamples(new Array(2049).fill(0))).toThrow(UsbArgumentError);
    expect(() => encodeIrSamples([Number.NaN])).toThrow(UsbArgumentError);
    expect(() => encodeIrSamples([Number.POSITIVE_INFINITY])).toThrow(UsbArgumentError);
    expect(() => encodeIrSamples([1e39])).toThrow(UsbArgumentError);
    expect(() => decodeIrSamples(new Uint8Array(0))).toThrow(ProtocolError);
    expect(() => decodeIrSamples(new Uint8Array(3))).toThrow(ProtocolError);
    expect(() => decodeIrSamples(new Uint8Array(4 * 2049))).toThrow(ProtocolError);
    expect(() => decodeIrSamples(new Uint8Array([0, 0, 0xc0, 0x7f]))).toThrow(ProtocolError);
    expect(() => decodeIrSamples(null)).toThrow(ProtocolError);
  });

  it("decodes IR slot lists and refuses malformed entries", () => {
    expect(decodeIrList(null)).toEqual([]);
    expect(
      decodeIrList([
        usbMap([
          [112, 3],
          [K_NAME, "Cab"],
        ]),
        usbMap([
          [112, 0],
          [K_NAME, bytes("Bass\0")],
        ]),
      ]),
    ).toEqual([
      [3, "Cab"],
      [0, "Bass"],
    ]);
    for (const bad of [
      "not a list",
      [null],
      [usbMap([[K_NAME, "No slot"]])],
      [
        usbMap([
          [112, -1],
          [K_NAME, "x"],
        ]),
      ],
      [
        usbMap([
          [112, true],
          [K_NAME, "x"],
        ]),
      ],
      [usbMap([[112, 0]])],
      [
        usbMap([
          [112, 1],
          [K_NAME, "x"],
        ]),
        usbMap([
          [112, 1],
          [K_NAME, "y"],
        ]),
      ],
    ]) {
      expect(() => decodeIrList(bad as never)).toThrow(ProtocolError);
    }
    expect(() => assertIrSlot(-1)).toThrow(UsbArgumentError);
    expect(() => assertIrSlot(true)).toThrow(UsbArgumentError);
    expect(assertIrSlot(0)).toBe(0);
  });
});

describe("device discovery shapes and the worker boundary", () => {
  it("describes Line 6 units and picks the one editable Helix", () => {
    expect(
      devicesFromDetected([
        { product: 0x4248, serial: " 2658588 " },
        { product: 0x4246, serial: "0001" },
      ]),
    ).toEqual([
      { product: 0x4248, model: "Helix Floor", serial: "2658588", editable: true },
      { product: 0x4246, model: "Line 6 device", serial: "0001", editable: false },
    ]);
    expect(detectEditable([{ product: 0x4248, serial: "2658588" }])?.model).toBe("Helix Floor");
    expect(
      detectEditable([
        { product: 0x4248, serial: "" },
        { product: 0x424a, serial: "" },
      ]),
    ).toBeNull();
    expect(detectEditable([{ product: 0x4246, serial: "" }])).toBeNull();
  });

  it("validates the typed worker request and response boundary", () => {
    expect(parseUsbWorkerRequest({ id: 1, method: "devices" })).toEqual({ id: 1, method: "devices" });
    expect(parseUsbWorkerRequest({ id: 2, method: "detect" })).toEqual({ id: 2, method: "detect" });
    expect(parseUsbWorkerRequest({ id: "1", method: "detect" })).toBeNull();
    expect(parseUsbWorkerRequest({ id: 1, method: "open" })).toBeNull();
    expect(
      isUsbWorkerResponse({
        id: 1,
        ok: true,
        method: "devices",
        devices: [{ product: 0x4248, model: "Helix Floor", serial: "", editable: true }],
      }),
    ).toBe(true);
    expect(isUsbWorkerResponse({ id: 1, ok: true, method: "detect", device: null })).toBe(true);
    expect(
      isUsbWorkerResponse({
        id: 1,
        ok: false,
        method: "detect",
        error: { code: "USB_UNAVAILABLE", message: "missing" },
      }),
    ).toBe(true);
    expect(isUsbWorkerResponse({ id: 1, ok: true, method: "devices", devices: [{ product: 1 }] })).toBe(false);
  });
});
