import { describe, expect, it } from "vitest";

import { commitToneAudition } from "../../src/main/services/ToneTrayPermanent";
import type { LiveSlotService } from "../../src/main/services/LiveSlotService";
import type { TransferOutcome } from "../../src/shared/types/floorCapture";
import type { ToneAudition } from "../../src/shared/types/tone3000";

const capture = {
  captureId: "tone-capture",
  version: "original" as const,
  contentIdentity: "a".repeat(64),
  ampId: "0a11ce01",
};

function audition(): ToneAudition {
  return {
    auditionId: "audition-1",
    capture,
    profile: { modelId: 99, name: "Profile 99" },
    contentIdentity: capture.contentIdentity,
    targetBlock: { dsp: 0, id: "block0" },
    presetContext: { presetId: "0:1", revision: "4", loadContext: "load-1" },
    previewAddress: { storage: "store", number: 1 },
  };
}

function outcome(state: TransferOutcome["state"], address = { storage: "store" as const, number: 6 }): TransferOutcome {
  return {
    operationId: 1,
    requestId: "request",
    capture,
    state,
    ...(state === "refused" ? {} : { address }),
    ...(state === "unknown" || state === "refused" ? { reason: "the outcome is not confirmed" } : {}),
  };
}

function harness(result: TransferOutcome = outcome("confirmed")) {
  const block = { dsp: 0, id: "block0", model: "HD2_AmpNAMLite", slot: 1, enabled: true };
  const calls: unknown[] = [];
  const puts: unknown[] = [];
  let cleaned = 0;
  const slots = {
    host: {
      syncEpoch: "load-1",
      syncRevision: 4,
      state: { blocks: [block], selected: { dsp: 0, id: "block0" }, preset: { setlist: 0, number: 1, name: "P" } },
    },
    permanentCapture: async (request: unknown) => {
      calls.push(request);
      return result;
    },
    captureBlock: () => ({ ok: true, symbol: "HD2_AmpNAMLite", placement: "store" }),
    putCapture: (_block: unknown, number: number, symbol: string) => {
      puts.push([number, symbol]);
      return [{ type: "state" }];
    },
    endPreview: (keepBlock: boolean) => {
      cleaned += 1;
      expect(keepBlock).toBe(true);
      return [{ type: "state" }];
    },
    applyState: () => undefined,
    stateMessage: () => [],
    libraryMessages: () => [],
    sessionStatus: () => [],
    notice: (text: string) => [{ type: "notice" as const, text }],
  } as unknown as LiveSlotService;
  return { slots, calls, puts, cleaned: () => cleaned };
}

describe("TONE3000 permanent commit", () => {
  it("saves the exact audition through the coordinator, places its confirmed number and then cleans the preview", async () => {
    const h = harness();
    const messages = await commitToneAudition(h.slots, audition(), "save", {});
    expect(h.calls[0]).toMatchObject({
      source: "tone",
      mode: "install",
      capture,
      targetBlock: { dsp: 0, id: "block0" },
      presetContext: { presetId: "0:1", revision: "4", loadContext: "load-1" },
      auditionId: "audition-1",
    });
    expect(h.puts).toEqual([[6, "HD2_AmpNAMLite"]]);
    expect(h.cleaned()).toBe(1);
    expect(
      messages.some((message) => message.type === "captureTransfer" && message.outcome.state === "confirmed"),
    ).toBe(true);
  });

  it("sends an explicit replace only with the chosen address and observed occupant", async () => {
    const h = harness(outcome("confirmed", { storage: "store", number: 5 }));
    await commitToneAudition(h.slots, audition(), "replace", {
      slot: 5,
      storage: "store",
      identity: "occupant-5",
    });
    expect(h.calls[0]).toMatchObject({
      mode: "replace",
      chosenAddress: { storage: "store", number: 5 },
      expectedIdentity: "occupant-5",
    });
    expect(h.puts).toEqual([[5, "HD2_AmpNAMLite"]]);
    expect(h.cleaned()).toBe(1);
  });

  it("leaves the preview and its block untouched for a refusal or unknown outcome", async () => {
    for (const state of ["refused", "unknown"] as const) {
      const h = harness(outcome(state));
      const messages = await commitToneAudition(h.slots, audition(), "save", {});
      expect(messages.some((message) => message.type === "captureTransfer" && message.outcome.state === state)).toBe(
        true,
      );
      expect(h.puts).toEqual([]);
      expect(h.cleaned()).toBe(0);
    }
  });

  it("invalidates a commit when the target block or preset context changed", async () => {
    const h = harness();
    const changed = audition();
    changed.presetContext = { ...changed.presetContext, revision: "5" };
    const messages = await commitToneAudition(h.slots, changed, "save", {});
    expect(h.calls).toEqual([]);
    expect(messages[0]).toMatchObject({ type: "notice" });
  });

  it("refuses Replace without an explicit observed destination", async () => {
    const h = harness();
    const messages = await commitToneAudition(h.slots, audition(), "replace", { slot: 5 });
    expect(h.calls).toEqual([]);
    expect(messages[0]?.type).toBe("notice");
  });
});
