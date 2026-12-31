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

  it("decodes current Full layout and version-region store information", () => {
    const info = decodeStoreInfo(
      map([
        [1, 2],
        [2, 128],
        [3, 48556],
        [4, 960],
        [5, true],
        [6, 127],
        [10, "8c35131c"],
        [14, 0],
        [15, "8c35131c"],
        [39, 1],
        [40, 639],
      ]),
    );
    expect(info).toMatchObject({
      ok: true,
      value: {
        layout: "8c35131c",
        versionMap: "8c35131c",
        versionRegion: { format: 1, mounted: true, blank: false, free: 639 },
      },
    });
    expect(
      decodeStoreInfo(
        map([
          [1, 2],
          [2, 128],
          [3, 48556],
          [4, 960],
          [5, true],
          [6, 127],
          [39, "mounted"],
        ]),
      ).ok,
    ).toBe(false);
  });

  it("keeps the numeric Full tokens and mounted version-region state reported by a live Floor", () => {
    const info = decodeStoreInfo(
      map([
        [1, 2],
        [2, 128],
        [3, 48556],
        [4, 960],
        [5, 1],
        [6, 128],
        [10, 1435463347],
        [14, 0],
        [15, 2352288540],
        [39, 2],
        [40, 640],
      ]),
    );
    expect(info).toMatchObject({
      ok: true,
      value: {
        layout: 1435463347,
        versionMap: 2352288540,
        versionRegion: { format: 1, mounted: true, blank: true, free: 640 },
      },
    });
  });

  it("decodes a version-aware list with a base, siblings, separate identities and a damaged slot", () => {
    const value = map([
      [1, 4],
      [
        2,
        [
          map([
            [11, 3],
            [5, 2],
            [8, "Amp"],
            [9, new Uint8Array([1])],
            [42, 0],
          ]),
          map([
            [11, 3],
            [5, 2],
            [8, "Amp"],
            [9, new Uint8Array([2])],
            [42, 1],
            [43, 0x0a11ce01],
          ]),
          map([
            [11, 3],
            [5, (16 << 8) | 2],
            [8, "Amp"],
            [9, new Uint8Array([3])],
            [42, 2],
            [43, 0x0a11ce01],
          ]),
          map([
            [11, 3],
            [42, 3],
            [16, 1],
          ]),
        ],
      ],
    ]);
    const decoded = decodeStoreList(value, true);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.entries.map((entry) => [entry.version, entry.place])).toEqual([
      ["original", 0],
      ["original", 1],
      ["light16", 2],
      ["light14", 3],
    ]);
    expect(decoded.value.entries[1]).toMatchObject({ ampId: "0a11ce01", identity: "02" });
    expect(decoded.value.entries[3]).toMatchObject({ damaged: true, identity: "", number: 3, place: 3 });
    expect(decoded.value.entries[1]?.ampId).not.toBe(decoded.value.entries[1]?.identity);
  });

  it("rejects a version list with a missing amp, wrong place, or a short answer", () => {
    const base = [11, 3] as [number, number];
    const rank = (entries: [number, unknown][]) =>
      decodeStoreList(
        map([
          [1, 2],
          [2, [map(entries)]],
        ]),
        true,
      ).ok;
    expect(rank([base, [5, 2], [8, "Amp"], [9, new Uint8Array([1])], [42, 1]])).toBe(false);
    expect(rank([base, [5, 2], [8, "Amp"], [9, new Uint8Array([1])], [42, 2], [43, 7]])).toBe(false);
    expect(rank([base, [5, 2], [8, "Amp"], [9, new Uint8Array([1])], [42, 0]])).toBe(true);
  });
});
