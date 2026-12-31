import { describe, expect, it } from "vitest";

import type { ToneStatus } from "../../src/domain/backend/tone3000";
import type { ServerMessage } from "../../src/shared/protocol/messages";
import { ToneTrayService } from "../../src/main/services/ToneTrayService";
import type { LiveSlotService } from "../../src/main/services/LiveSlotService";

function settled(identity = "capture-1"): ToneStatus {
  return {
    running: false,
    done: true,
    text: "Added Profile 99 to the NAM library.",
    error: "",
    cancelled: false,
    tone_id: 7,
    tone_name: "Tone Seven",
    model_id: 99,
    model_name: "Profile 99",
    identity,
  };
}

function harness(options: { block?: boolean; store?: boolean } = {}): {
  tray: ToneTrayService;
  slots: LiveSlotService;
  uploaded: unknown[];
  deleted: number[];
  puts: unknown[];
  ended: () => number;
} {
  const block = { dsp: 0, id: "block0", model: "HD2_AmpNAMLite", slot: 3, enabled: true };
  const uploaded: unknown[] = [];
  const deleted: number[] = [];
  const puts: unknown[] = [];
  let endCalls = 0;
  const adapter = {
    list: (connectionId: string) => ({ ok: true, value: { connectionId, entries: [{ number: 1 }] } }),
    upload: (params: unknown) => {
      uploaded.push(params);
      return { ok: true, number: 2 };
    },
    delete: (number: number) => {
      deleted.push(number);
      return { ok: true, number };
    },
  };
  const slots = {
    host: { syncEpoch: "store-connection", state: { blocks: options.block === false ? [] : [block] } },
    preview: null,
    selectedBlock: () => (options.block === false ? null : block),
    auditionBlock: () => (options.block === false ? null : block),
    canAudition: () => options.block !== false,
    entry: (identity: string) => (identity === "capture-1" ? { name: "Profile 99" } : undefined),
    captureBlock: () => ({
      ok: true,
      symbol: "HD2_AmpNAMLite",
      placement: options.store === false ? "ir-slot" : "store",
    }),
    storeAdapter: () => adapter,
    payloads: { payloadFor: async () => ({ name: "Profile 99", samples: [0.1, 0.2], contentId: "x" }) },
    putCapture: (_block: unknown, number: number, symbol: string) => {
      puts.push([number, symbol]);
      block.slot = number;
      return [{ type: "state" }];
    },
    sync: () => undefined,
    applyState: () => undefined,
    stateMessage: () => [],
    sessionStatus: () => [],
    notice: (text: string): ServerMessage[] => [{ type: "notice", text }],
    failure: (error: unknown): ServerMessage[] => [{ type: "notice", text: String(error) }],
    endPreview: () => {
      endCalls += 1;
      const preview = slots.preview;
      slots.preview = null;
      if (preview?.store) deleted.push(preview.store.number);
      return [{ type: "state" }];
    },
  } as unknown as LiveSlotService;
  return {
    tray: new ToneTrayService(slots),
    slots,
    uploaded,
    deleted,
    puts,
    ended: () => endCalls,
  };
}

function trayOf(messages: ServerMessage[]): Record<string, unknown> | null {
  const message = messages.find((item) => item.type === "session" && item.kind === "tone");
  return message && message.type === "session" ? ((message.data as Record<string, unknown>) ?? null) : null;
}

describe("TONE3000 capture previews", () => {
  it("auditions a settled selection through a temporary store number and ends on the block's own capture", async () => {
    const h = harness();
    const messages = await h.tray.selectionSettled(settled());
    expect(h.uploaded[0]).toMatchObject({ action: "preview", kind: "original", number: 2 });
    expect(h.puts).toEqual([[2, "HD2_AmpNAMLite"]]);
    expect(h.slots.preview).toMatchObject({ identity: "capture-1", store: { number: 2 }, slot: 3 });
    expect(messages.some((message) => message.type === "tone")).toBe(true);
    expect(trayOf(messages)).toMatchObject({ preview: true, trial: "capture-1" });

    const ended = await h.tray.handle({ do: "end", trial: "capture-1" });
    expect(h.ended()).toBe(1);
    expect(h.deleted).toContain(2);
    expect(h.slots.preview).toBeNull();
    expect(trayOf(ended)).toMatchObject({ preview: false, trial: null });
  });

  it("does not upload anything when no NAM block is selected", async () => {
    const h = harness({ block: false });
    const messages = await h.tray.selectionSettled(settled());
    expect(h.uploaded).toEqual([]);
    expect(trayOf(messages)).toMatchObject({ preview: false, bound: false, none: true });
    expect(trayOf(messages)?.said).toContain("Select a NAM block");
  });

  it("does not treat a failed or cancelled TONE3000 selection as a preview", async () => {
    const h = harness();
    const messages = await h.tray.selectionSettled({
      ...settled(""),
      done: true,
      error: "The download failed.",
      identity: "",
    });
    expect(h.uploaded).toEqual([]);
    expect(trayOf(messages)).toBeNull();
  });
});
