import { describe, expect, it } from "vitest";

import {
  decodeStoreInfo,
  decodeStoreList,
  encodeStoreRequest,
  storeKindOf,
} from "../../src/domain/backend/firmware/captureStoreProtocol";
import { crc32 } from "../../src/domain/backend/firmware/crc32";
import type { UsbMap } from "../../src/domain/backend/usb/types";

function map(entries: [number, unknown][]): UsbMap {
  return new Map(entries) as UsbMap;
}

describe("capture-store codec", () => {
  it("matches the standard zlib CRC-32 check value", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("encodes a LIST request and reads the INFO word without guessing missing fields", () => {
    expect([...(encodeStoreRequest("LIST", { 2: 0, 3: 16 }) as Map<number, unknown>)]).toEqual([
      [1, 1],
      [2, 0],
      [3, 16],
    ]);
    const info = decodeStoreInfo(
      map([
        [1, 2],
        [2, 128],
        [3, 32768],
        [4, 960],
        [5, true],
        [6, 4],
        [14, 1],
      ]),
    );
    expect(info.ok).toBe(true);
    if (info.ok) expect(info.value).toMatchObject({ mounted: true, free: 4, armed: true });
    expect(
      decodeStoreInfo(
        map([
          [1, 2],
          [2, 128],
          [5, true],
        ]),
      ).ok,
    ).toBe(false);
  });

  it("reads the live numeric INFO flags and recognizes a blank store", () => {
    const blank = decodeStoreInfo(
      map([
        [1, null],
        [2, 128],
        [3, 48556],
        [4, 960],
        [5, 0],
        [6, 0],
        [14, 0],
        [35, 2],
      ]),
    );
    expect(blank).toEqual({
      ok: true,
      value: {
        format: null,
        slots: 128,
        fileMax: 48556,
        putMax: 960,
        mounted: false,
        blank: true,
        free: 0,
        armed: false,
      },
    });
    const formatted = decodeStoreInfo(
      map([
        [1, 2],
        [2, 128],
        [3, 48556],
        [4, 960],
        [5, 1],
        [6, 127],
        [14, 0],
        [35, 5],
      ]),
    );
    expect(formatted).toMatchObject({ ok: true, value: { format: 2, mounted: true, blank: false, free: 127 } });
  });

  it("decodes the live numeric damaged marker on a listed entry", () => {
    const value = map([
      [1, 1],
      [
        2,
        [
          map([
            [11, 4],
            [5, 2],
            [8, ""],
            [9, new Uint8Array(16)],
            [16, 1],
          ]),
        ],
      ],
    ]);
    const decoded = decodeStoreList(value);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) expect(decoded.value.entries[0]).toMatchObject({ number: 4, damaged: true });
  });

  it("maps versions to their kind word and decodes a complete store list", () => {
    expect(storeKindOf("light16")).toEqual({ kind: 2, layers: 16 });
    const value = map([
      [1, 1],
      [
        2,
        [
          map([
            [11, 4],
            [5, (16 << 8) | 2],
            [8, "Amp"],
            [9, new Uint8Array([1, 255])],
          ]),
        ],
      ],
    ]);
    const decoded = decodeStoreList(value);
    expect(decoded.ok).toBe(true);
    if (decoded.ok)
      expect(decoded.value.entries[0]).toMatchObject({ number: 4, kind: "light16", name: "Amp", identity: "01ff" });
  });

  it("rejects partial rows, unknown layers and missing identities instead of returning a partial list", () => {
    expect(
      decodeStoreList(
        map([
          [1, 1],
          [
            2,
            [
              map([
                [11, 4],
                [5, (15 << 8) | 2],
                [8, "Amp"],
                [9, new Uint8Array([1])],
              ]),
            ],
          ],
        ]),
      ).ok,
    ).toBe(false);
    expect(
      decodeStoreList(
        map([
          [1, 1],
          [
            2,
            [
              map([
                [11, 4],
                [5, 2],
                [8, "Amp"],
              ]),
            ],
          ],
        ]),
      ).ok,
    ).toBe(false);
    expect(
      decodeStoreList(
        map([
          [1, 1],
          [
            2,
            [
              map([
                [11, 129],
                [5, 1],
                [8, "Amp"],
                [9, new Uint8Array([1])],
              ]),
            ],
          ],
        ]),
      ).ok,
    ).toBe(false);
  });
});
