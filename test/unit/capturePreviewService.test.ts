import { describe, expect, it } from "vitest";

import { previewName } from "../../src/domain/backend/live/liveSlots";
import { CapturePreviewService, type CapturePreviewStore } from "../../src/main/services/floor/CapturePreviewService";
import type { StoreEntry } from "../../src/shared/types/floorCapture";
import type { CaptureStoreWriteResult } from "../../src/main/services/floor/CaptureStoreWorkerAdapter";

interface Calls {
  listed: string[];
  uploaded: unknown[];
  deleted: number[];
}

type StoreResult = ReturnType<CapturePreviewStore["list"]>;
type UploadResult = CaptureStoreWriteResult;

function service(
  options: {
    entries?: readonly StoreEntry[];
    list?: StoreResult;
    upload?: UploadResult;
    remove?: CaptureStoreWriteResult;
  } = {},
): { preview: CapturePreviewService; calls: Calls } {
  const calls: Calls = { listed: [], uploaded: [], deleted: [] };
  const store: CapturePreviewStore = {
    list(connectionId: string): StoreResult {
      calls.listed.push(connectionId);
      return (
        options.list ?? {
          ok: true,
          value: { connectionId, entries: options.entries ?? [] },
        }
      );
    },
    upload(params): UploadResult {
      calls.uploaded.push(params);
      return options.upload ?? { ok: true, number: params.number ?? 0 };
    },
    delete(number: number): CaptureStoreWriteResult {
      calls.deleted.push(number);
      return options.remove ?? { ok: true, number };
    },
  };
  return { preview: new CapturePreviewService(store), calls };
}

describe("temporary store capture previews", () => {
  it("uses the lowest free store number for a prefixed temporary upload", () => {
    const { preview, calls } = service({
      entries: [1, 2, 4].map((number) => ({ number, kind: "original", name: "Amp", identity: String(number) })),
    });
    const result = preview.start("connection-1", {
      name: "Plexi",
      kind: "original",
      data: new Uint8Array([1, 2, 3]),
    });
    expect(result).toEqual({ ok: true, number: 3 });
    expect(calls.listed).toEqual(["connection-1"]);
    expect(calls.uploaded).toEqual([
      {
        action: "preview",
        kind: "original",
        number: 3,
        name: previewName("Plexi"),
        data: new Uint8Array([1, 2, 3]),
      },
    ]);
    expect((calls.uploaded[0] as { name: string }).name.startsWith("~HXUB ")).toBe(true);
  });

  it("refuses a full or unreadable store without uploading anything", () => {
    const full = service({
      entries: Array.from({ length: 128 }, (_, index) => ({
        number: index + 1,
        kind: "original",
        name: "Amp",
        identity: String(index + 1),
      })),
    });
    expect(full.preview.start("c", { name: "Plexi", kind: "original", data: new Uint8Array([1]) })).toEqual({
      ok: false,
      outcome: "refused",
      reason: "No free capture-store number is available for a preview.",
    });
    expect(full.calls.uploaded).toEqual([]);

    const unreadable = service({ list: { ok: false, reason: "The Floor's capture list could not be read." } });
    expect(unreadable.preview.start("c", { name: "Plexi", kind: "original", data: new Uint8Array([1]) })).toEqual({
      ok: false,
      outcome: "refused",
      reason: "The Floor's capture list could not be read.",
    });
    expect(unreadable.calls.uploaded).toEqual([]);
  });

  it("keeps an unknown upload outcome and removes a preview only by its allocated number", () => {
    const unknown = service({ entries: [], upload: { ok: false, outcome: "unknown", reason: "The link was lost." } });
    expect(unknown.preview.start("c", { name: "Plexi", kind: "original", data: new Uint8Array([1]) })).toEqual({
      ok: false,
      outcome: "unknown",
      reason: "The link was lost.",
    });

    const ended = service();
    expect(ended.preview.end(7)).toEqual({ ok: true });
    expect(ended.calls.deleted).toEqual([7]);

    const failed = service({ remove: { ok: false, outcome: "refused", reason: "The Floor refused the delete." } });
    expect(failed.preview.end(7)).toEqual({ ok: false, reason: "The Floor refused the delete." });
  });

  it("does not invent a store when no librarian channel exists", () => {
    const missing = new CapturePreviewService(null);
    expect(missing.start("c", { name: "Plexi", kind: "original", data: new Uint8Array([1]) })).toEqual({
      ok: false,
      outcome: "refused",
      reason: "The Floor's librarian channel is unavailable.",
    });
  });
});
