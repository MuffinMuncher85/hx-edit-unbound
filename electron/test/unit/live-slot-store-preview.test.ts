import { describe, expect, it } from "vitest";

import { pickAction } from "../../src/main/services/LiveSlotCaptureActions";
import { liveSlotEndPreview } from "../../src/main/services/LiveSlotView";
import type { LiveSlotService } from "../../src/main/services/LiveSlotService";

describe("store-capable capture preview", () => {
  it("uploads to a free temporary store number and removes it when the preview ends", async () => {
    const uploaded: unknown[] = [];
    const deleted: unknown[] = [];
    const puts: unknown[] = [];
    const adapter = {
      list: () => ({ ok: true, value: { connectionId: "c", entries: [] } }),
      upload: (params: unknown) => {
        uploaded.push(params);
        return { ok: true, number: 1 };
      },
      delete: (number: number) => {
        deleted.push(number);
        return { ok: true, number };
      },
    };
    const block = { dsp: 0, id: "block0", model: "HD2_AmpNAMLite" };
    const slots = {
      selectedBlock: () => block,
      canAudition: () => true,
      entry: (id: string) => (id === "cap" ? { name: "Plexi" } : undefined),
      captureBlock: () => ({ ok: true, symbol: "HD2_AmpNAMLite", placement: "store" }),
      storeAdapter: () => adapter,
      preview: null,
      endPreview: () => [],
      payloads: { payloadFor: async () => ({ name: "Plexi", samples: [0.1, 0.2, 0.3], contentId: "x" }) },
      putCapture: (_block: unknown, number: number, symbol: string) => {
        puts.push([number, symbol]);
        return [{ type: "state" }];
      },
      sync: () => undefined,
      applyState: () => undefined,
      stateMessage: () => [],
      sessionStatus: () => [],
      failure: (error: unknown) => [{ type: "notice", text: String(error) }],
      notice: (text: string) => [{ type: "notice", text }],
      host: { syncEpoch: "c", state: { blocks: [block] } },
    } as unknown as LiveSlotService;
    const result = await pickAction(slots, "cap");
    expect(uploaded[0]).toMatchObject({ action: "preview", kind: "original", number: 1 });
    expect((uploaded[0] as { data: Uint8Array }).data.length).toBeGreaterThan(0);
    expect(puts).toEqual([[1, "HD2_AmpNAMLite"]]);
    expect(slots.preview?.store).toEqual({ number: 1 });
    expect(result[0]).toEqual({ type: "state" });
    liveSlotEndPreview(slots);
    expect(deleted).toEqual([1]);
    expect(slots.preview).toBeNull();
  });
});
