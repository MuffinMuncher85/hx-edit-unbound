import { describe, expect, it } from "vitest";

import { CaptureStoreWorkerAdapter } from "../../src/main/services/floor/CaptureStoreWorkerAdapter";
import type { LiveEditorChannel } from "../../src/domain/backend/live/liveTypes";
import type { UsbMap, UsbValue } from "../../src/domain/backend/usb/types";
import { crc32 } from "../../src/domain/backend/firmware/crc32";

function reply(entries: [number, unknown][]): UsbMap {
  return new Map(entries) as UsbMap;
}

function entry(number: number, kind: number): UsbMap {
  return reply([
    [11, number],
    [5, kind],
    [8, "Amp"],
    [9, new Uint8Array([number])],
  ]);
}

/** A tiny stateful Floor for the write gate, staged upload and DELETE commands. */
function storeChannel(): LiveEditorChannel {
  const stored = new Map<number, UsbMap>();
  const payloads = new Map<number, Uint8Array>();
  let gate = false;
  let stage: {
    token?: unknown;
    idx: number;
    kind?: unknown;
    name?: unknown;
    cid?: unknown;
    chunks: Uint8Array[];
  } | null = null;
  return {
    request: (_command, params) => {
      const map = params as UsbMap;
      const op = map.get(1);
      if (op === 0)
        return reply([
          [1, 2],
          [2, 128],
          [3, 1],
          [4, 960],
          [5, true],
          [6, 128 - stored.size],
          [14, gate ? 1 : 0],
        ]);
      if (op === 1) {
        const start = Number(map.get(2) ?? 0);
        return reply([
          [1, stored.size],
          [2, [...stored.values()].slice(start, start + 16)],
        ]);
      }
      if (op === 0x48) {
        gate = map.get(13) === 1;
        return reply([[14, gate ? 1 : 0]]);
      }
      if (op === 2) {
        let idx = Number(map.get(11));
        if (idx < 1)
          for (idx = 1; stored.has(idx); idx += 1) {
            /* allocate the lowest free number */
          }
        stage = { token: map.get(2), idx, kind: map.get(5), name: map.get(8), cid: map.get(9), chunks: [] };
        return reply([
          [11, idx],
          [4, 960],
        ]);
      }
      if (op === 3 && stage) {
        stage.chunks.push(map.get(4) as Uint8Array);
        return reply([]);
      }
      if (op === 4 && stage) {
        const data = stage.chunks.flatMap((chunk) => [...chunk]);
        payloads.set(stage.idx, Uint8Array.from(data));
        const cid = new Uint8Array(stage.cid as Uint8Array);
        stored.set(
          stage.idx,
          reply([
            [11, stage.idx],
            [5, stage.kind],
            [8, stage.name],
            [9, cid],
            [6, data.length],
            [7, crc32(Uint8Array.from(data))],
          ]),
        );
        stage = null;
        return reply([]);
      }
      if (op === 5) {
        stage = null;
        return reply([]);
      }
      if (op === 6) {
        const index = Number(map.get(11));
        const storedEntry = stored.get(index);
        const storedCid = storedEntry?.get(9);
        const sentCid = map.get(9);
        if (
          map.get(13) !== 1 &&
          (!(sentCid instanceof Uint8Array) ||
            !(storedCid instanceof Uint8Array) ||
            sentCid.length !== storedCid.length ||
            sentCid.some((byte, offset) => byte !== storedCid[offset]))
        )
          throw new Error("DELETE needs the capture identity");
        stored.delete(Number(map.get(11)));
        payloads.delete(Number(map.get(11)));
        return reply([]);
      }
      if (op === 7) {
        const data = payloads.get(Number(map.get(11)));
        if (!data) return new Uint8Array();
        return data.slice(Number(map.get(3)), Number(map.get(3)) + Number(map.get(12)));
      }
      throw new Error("unexpected store request " + String(op));
    },
  };
}

describe("capture-store worker adapter", () => {
  it("reads INFO and every LIST page without accepting each page as a complete store", () => {
    const requests: UsbValue[] = [];
    const channel: LiveEditorChannel = {
      request: (_command, params) => {
        requests.push(params ?? null);
        if (params instanceof Map && params.get(1) === 0) {
          return reply([
            [1, 2],
            [2, 128],
            [3, 1],
            [4, 960],
            [5, true],
            [6, 2],
            [14, 0],
          ]);
        }
        const start = params instanceof Map ? params.get(2) : 0;
        return reply([
          [1, 2],
          [2, [entry(start === 0 ? 1 : 2, start === 0 ? 1 : 2)]],
        ]);
      },
    };
    const adapter = new CaptureStoreWorkerAdapter(channel);
    expect(adapter.info()).toMatchObject({ ok: true, value: { free: 2, mounted: true } });
    const listed = adapter.list("connection");
    expect(listed.ok).toBe(true);
    if (listed.ok) expect(listed.value.entries.map((item) => item.number)).toEqual([1, 2]);
    expect(requests).toHaveLength(3);
  });

  it("rejects a short list instead of returning only what arrived", () => {
    const channel: LiveEditorChannel = {
      request: (_command, params) =>
        reply([
          [1, 2],
          [2, params instanceof Map && params.get(2) === 0 ? [entry(1, 1)] : []],
        ]),
    };
    expect(new CaptureStoreWorkerAdapter(channel).list("connection").ok).toBe(false);
  });

  it("uploads, replaces and deletes with read-back confirmation", () => {
    const channel = storeChannel();
    const adapter = new CaptureStoreWorkerAdapter(channel);
    const params = {
      action: "upload" as const,
      kind: "original" as const,
      name: "Amp",
      data: new Uint8Array([1, 2, 3]),
    };
    const uploaded = adapter.upload(params);
    expect(uploaded).toEqual({ ok: true, number: 1 });
    const afterUpload = adapter.list("connection");
    expect(afterUpload.ok && afterUpload.value.entries.length).toBe(1);
    const replaced = adapter.upload({ ...params, action: "replace", number: 1, data: new Uint8Array([4, 5]) });
    expect(replaced).toEqual({ ok: true, number: 1 });
    const listed = adapter.list("connection");
    const identity = listed.ok ? listed.value.entries[0]?.identity : undefined;
    expect(identity).toBeTruthy();
    expect(adapter.read(1)).toEqual({ ok: true, data: new Uint8Array([4, 5]) });
    expect(adapter.delete(1, identity).ok).toBe(true);
    expect(adapter.list("connection")).toMatchObject({ ok: true, value: { entries: [] } });
  });

  it("refuses before BEGIN when the write gate does not open", () => {
    const channel: LiveEditorChannel = {
      request: (_command, params) => {
        const map = params as UsbMap;
        if (map.get(1) === 0x48) return reply([[14, 0]]);
        throw new Error("the upload must not proceed");
      },
    };
    expect(
      new CaptureStoreWorkerAdapter(channel).upload({
        action: "upload",
        kind: "original",
        name: "Amp",
        data: new Uint8Array([1]),
      }),
    ).toMatchObject({ ok: false, outcome: "refused" });
  });

  it("reports an uncertain commit as unknown instead of saying nothing changed", () => {
    const inner = storeChannel();
    const channel: LiveEditorChannel = {
      request: (command, params) => {
        if (params instanceof Map && params.get(1) === 4) throw new Error("the link was lost after COMMIT");
        return inner.request(command, params);
      },
    };
    expect(
      new CaptureStoreWorkerAdapter(channel).upload({
        action: "upload",
        kind: "original",
        name: "Amp",
        data: new Uint8Array([1]),
      }),
    ).toMatchObject({ ok: false, outcome: "unknown" });
  });
});
