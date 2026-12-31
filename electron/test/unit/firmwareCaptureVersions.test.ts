import { describe, expect, it } from "vitest";

import { CaptureStoreVersionAdapter } from "../../src/main/services/floor/CaptureStoreVersionAdapter";
import {
  captureStoreIdentity,
  decodeStoreList,
  storeKindOf,
  storePlaceOf,
} from "../../src/domain/backend/firmware/captureStoreProtocol";
import type { LiveEditorChannel } from "../../src/domain/backend/live/liveTypes";
import type { UsbMap } from "../../src/domain/backend/usb/types";
import type { CaptureKind } from "../../src/shared/types/floorFirmware";
import { wavFromSamples } from "../../src/domain/backend/ir";

function reply(entries: [number, unknown][]): UsbMap {
  return new Map(entries) as UsbMap;
}

interface Stored {
  number: number;
  kind: CaptureKind;
  amp: number;
  place: number;
  name: string;
  cid: Uint8Array;
  data: Uint8Array;
  damaged?: boolean;
}

/** Stateful version-region floor, including the write gate, staging, replace, delete and damaged rows. */
function versionChannel() {
  const entries: Stored[] = [];
  let gate = false;
  let afterCommitFailure = false;
  let stage: {
    token: number;
    number: number;
    kind: CaptureKind;
    amp: number;
    place: number;
    name: string;
    cid: Uint8Array;
    replace: boolean;
    chunks: Uint8Array[];
  } | null = null;
  const kindWord = (kind: CaptureKind) => {
    const word = storeKindOf(kind)!;
    return word.kind | (word.layers << 8);
  };
  const channel: LiveEditorChannel = {
    request: (_command, raw) => {
      const map = raw as UsbMap;
      const op = map.get(1);
      if (op === 0)
        return reply([
          [1, 2],
          [2, 128],
          [3, 128],
          [4, 960],
          [5, 1],
          [6, 127],
          [14, gate ? 1 : 0],
          [10, "layout"],
          [15, "vmap"],
          [39, 1],
          [40, 640 - entries.length],
        ]);
      if (op === 1) {
        const page = entries.map((entry) =>
          entry.damaged
            ? reply([
                [11, entry.number],
                [42, entry.place],
                [16, 1],
              ])
            : reply([
                [11, entry.number],
                [5, kindWord(entry.kind)],
                [8, entry.name],
                [9, entry.cid],
                [42, entry.place],
                [43, entry.amp],
                [16, 0],
              ]),
        );
        const start = Number(map.get(2) ?? 0);
        return reply([
          [1, entries.length],
          [2, page.slice(start, start + Number(map.get(3) ?? 16))],
        ]);
      }
      if (op === 0x48) {
        gate = map.get(13) === 1;
        return reply([[14, gate ? 1 : 0]]);
      }
      if (op === 2) {
        const number = Number(map.get(11));
        const kind = kindFromWord(Number(map.get(5)));
        if (!kind || !Number.isInteger(number) || number < 1 || number > 128) throw new Error("-3");
        const amp = Number(map.get(15));
        const place = storePlaceOf(kind);
        if (entries.some((entry) => entry.number === number && entry.amp !== amp)) throw new Error("-69");
        const existing = entries.find((entry) => entry.number === number && entry.place === place);
        if (existing && map.get(13) !== 1) throw new Error("-67");
        stage = {
          token: Number(map.get(2)),
          number,
          kind,
          amp,
          place,
          name: String(map.get(8) ?? ""),
          cid: new Uint8Array(map.get(9) as Uint8Array),
          replace: map.get(13) === 1,
          chunks: [],
        };
        return reply([
          [11, number],
          [4, 960],
        ]);
      }
      if (op === 3 && stage) {
        stage.chunks.push(map.get(4) as Uint8Array);
        return reply([]);
      }
      if (op === 4 && stage) {
        const current = stage;
        const data = Uint8Array.from(current.chunks.flatMap((chunk) => [...chunk]));
        const index = entries.findIndex((entry) => entry.number === current.number && entry.place === current.place);
        if (index >= 0) entries.splice(index, 1);
        entries.push({
          number: current.number,
          kind: current.kind,
          amp: current.amp,
          place: current.place,
          name: current.name,
          cid: current.cid,
          data,
        });
        stage = null;
        if (afterCommitFailure) {
          afterCommitFailure = false;
          throw new Error("the link was lost after COMMIT");
        }
        return reply([]);
      }
      if (op === 5) {
        stage = null;
        return reply([]);
      }
      if (op === 6) {
        const number = Number(map.get(11));
        const place = map.get(17) === undefined ? 0 : Number(map.get(17));
        const index = entries.findIndex((entry) => entry.number === number && entry.place === place);
        if (index < 0) throw new Error("-46");
        entries.splice(index, 1);
        return reply([]);
      }
      throw new Error("unexpected store request " + String(op));
    },
  };
  return {
    channel,
    entries,
    failAfterNextCommit: () => {
      afterCommitFailure = true;
    },
  };
}

function kindFromWord(word: number): CaptureKind | null {
  const kind = word & 0xff;
  const layers = (word >> 8) & 0xff;
  if (kind === 1) return "full";
  if (kind === 3) return "pedal";
  if (kind !== 2) return null;
  if (layers === 0) return "original";
  if (layers === 16) return "light16";
  if (layers === 14) return "light14";
  return null;
}

const original = wavFromSamples([0.1, 0.2]);
const lighter = wavFromSamples([0.3, 0.4]);
const replaced = wavFromSamples([0.5, 0.6]);
const full = wavFromSamples([0.7, 0.8]);

function params(kind: CaptureKind, data: Uint8Array, number = 3, ampId = "0a11ce01") {
  return {
    mode: "upload" as const,
    kind,
    number,
    ampId,
    name: "Amp",
    data,
    ...(kind === "full" ? { layout: "layout", versionMap: "vmap" } : {}),
  };
}

describe("version-region capture-store adapter", () => {
  it("lists complete versions with distinct place, amplifier and content identity facts", () => {
    const floor = versionChannel();
    const adapter = new CaptureStoreVersionAdapter(floor.channel);
    expect(adapter.upload(params("original", original))).toEqual({ ok: true, number: 3 });
    expect(adapter.upload(params("light16", lighter))).toEqual({ ok: true, number: 3 });
    const listed = adapter.list("connection");
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.value.complete).toBe(true);
    expect(listed.value.entries.map((entry) => [entry.version, entry.place])).toEqual([
      ["original", 1],
      ["light16", 2],
    ]);
    expect(listed.value.entries[0]).toMatchObject({
      number: 3,
      ampId: "0a11ce01",
      identity: captureStoreIdentity(original).identity,
    });
    expect(listed.value.entries[0]?.ampId).not.toBe(listed.value.entries[0]?.identity);
  });

  it("replaces and deletes one version while preserving its sibling and refusing another amplifier", () => {
    const floor = versionChannel();
    const adapter = new CaptureStoreVersionAdapter(floor.channel);
    adapter.upload(params("original", original));
    adapter.upload(params("light16", lighter));
    const before = adapter.list("check");
    const originalEntry = before.ok ? before.value.entries.find((entry) => entry.version === "original") : undefined;
    const sibling = before.ok ? before.value.entries.find((entry) => entry.version === "light16") : undefined;
    expect(adapter.upload({ ...params("light16", lighter, 3, "0b0b0b02") }).ok).toBe(false);
    const replacedResult = adapter.upload({
      ...params("original", replaced),
      mode: "replace",
      expectedIdentity: originalEntry?.identity,
    });
    expect(replacedResult).toEqual({ ok: true, number: 3 });
    const afterReplace = adapter.list("check");
    expect(afterReplace.ok && afterReplace.value.entries.find((entry) => entry.version === "light16")?.identity).toBe(
      sibling?.identity,
    );
    expect(
      adapter.delete({
        ...params("light16", lighter),
        mode: "delete",
        expectedIdentity: sibling?.identity,
      }),
    ).toEqual({ ok: true, number: 3 });
    const afterDelete = adapter.list("check");
    expect(afterDelete.ok && afterDelete.value.entries.map((entry) => entry.version)).toEqual(["original"]);
  });

  it("reports unknown after a sent commit and a fresh list can prove what landed", () => {
    const floor = versionChannel();
    const adapter = new CaptureStoreVersionAdapter(floor.channel);
    floor.failAfterNextCommit();
    const written = adapter.upload(params("original", original));
    expect(written).toMatchObject({ ok: false, outcome: "unknown" });
    const listed = adapter.list("check");
    expect(listed.ok && listed.value.entries.map((entry) => entry.version)).toEqual(["original"]);
  });

  it("keeps damaged entries visible and refuses them as usable occupants", () => {
    const floor = versionChannel();
    floor.entries.push({
      number: 4,
      kind: "light14",
      amp: 0x0a11ce01,
      place: 3,
      name: "",
      cid: new Uint8Array(16),
      data: new Uint8Array(),
      damaged: true,
    });
    const listed = new CaptureStoreVersionAdapter(floor.channel).list("check");
    expect(listed.ok).toBe(true);
    if (listed.ok) expect(listed.value.entries[0]).toMatchObject({ damaged: true, number: 4, place: 3 });
    expect(new CaptureStoreVersionAdapter(floor.channel).upload(params("light14", lighter, 4)).ok).toBe(false);
  });

  it("uploads Full only with the current layout and verifies it at its own number", () => {
    const floor = versionChannel();
    const adapter = new CaptureStoreVersionAdapter(floor.channel);
    expect(adapter.upload({ ...params("full", full), layout: undefined, versionMap: undefined })).toMatchObject({
      ok: false,
      outcome: "refused",
    });
    expect(adapter.upload({ ...params("full", full), layout: "stale" })).toMatchObject({
      ok: false,
      outcome: "refused",
    });
    expect(adapter.upload(params("full", full, 9))).toEqual({ ok: true, number: 9 });
    const listed = adapter.list("check");
    expect(listed.ok && listed.value.entries.find((entry) => entry.number === 9)?.version).toBe("full");
  });
});
