import { describe, expect, it } from "vitest";

import type { LiveSessionService } from "../../src/domain/backend/live";
import { FirmwareWorkerHost, answerFirmwareAsk } from "../../src/main/workers/FirmwareWorkerHost";
import { profileSettingsReading } from "../fixtures/floor-firmware/FloorSimulator";

function fakeSession(info: unknown): LiveSessionService {
  return {
    syncEpoch: "connection-1",
    editor: { info: () => info, port: { link: { product: 0x4248 } } },
  } as unknown as LiveSessionService;
}

describe("worker firmware host", () => {
  it("returns a current capability record from the live identify reply", async () => {
    const identity = new Map<unknown, unknown>([
      ["fmt", 1],
      ["blocks", [[380, 3600]]],
    ]);
    const response = await new FirmwareWorkerHost().handle(fakeSession(identity), { id: 1, method: "capabilities" });
    expect(response.ok).toBe(true);
    if (!response.ok) return;
    expect(response.result).toBe("confirmed");
    expect((response.value as { status: string }).status).toBe("current");
  });

  it("serializes repeated caller request ids without treating the next request as a duplicate", async () => {
    const identity = new Map<unknown, unknown>([
      ["fmt", 1],
      ["blocks", [[380, 3600]]],
    ]);
    const host = new FirmwareWorkerHost();
    const session = fakeSession(identity);
    const first = await host.handle(session, { id: 1, method: "capabilities" });
    const second = await host.handle(session, { id: 1, method: "capabilities" });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
  });

  it("refuses an operation whose hardware adapter is not wired yet", async () => {
    const response = await new FirmwareWorkerHost().handle(fakeSession(null), {
      id: 2,
      method: "settings",
      params: { action: "read" },
    });
    expect(response).toMatchObject({ ok: true, result: "refused" });
  });

  it("reports absent settings and metronome support instead of leaving the page pending", async () => {
    const identity = new Map<unknown, unknown>([
      ["fmt", 1],
      ["blocks", [[380, 3250]]],
    ]);
    const settings = await answerFirmwareAsk(fakeSession(identity), {
      id: 7,
      method: "settings",
      params: { action: "read" },
    });
    expect(settings.find((message) => message.type === "floorSettingsReading")).toMatchObject({
      type: "floorSettingsReading",
      reading: { status: "unavailable", reason: "This firmware has no readable settings table.", groups: [] },
    });
    const metronome = await answerFirmwareAsk(fakeSession(identity), {
      id: 8,
      method: "metronome",
      params: { action: "read", presetId: "0:1", loadContext: "load-1" },
    });
    expect(metronome.find((message) => message.type === "metronomeChange")).toMatchObject({
      type: "metronomeChange",
      outcome: { result: "refused", state: { source: "unsupported", status: "unavailable" } },
    });
  });

  it("turns a typed capability ask into the renderer's operation and capability messages", async () => {
    const identity = new Map<unknown, unknown>([
      ["fmt", 1],
      ["blocks", [[380, 3600]]],
    ]);
    const messages = await answerFirmwareAsk(fakeSession(identity), { id: 3, method: "capabilities" });
    expect(messages.some((message) => message.type === "firmwareOperation")).toBe(true);
    expect(messages.some((message) => message.type === "firmwareCapabilities")).toBe(true);
    expect(messages[0]).toMatchObject({ type: "firmwareOperation", operation: { state: "confirmed", id: 3 } });
  });

  it("publishes injected settings reading and change outcomes through the typed worker host", async () => {
    const reading = profileSettingsReading("settings-valid");
    let value = 3;
    const row = reading.groups.flatMap((group) => group.rows).find((item) => item.identifier === "auto-impedance");
    if (!row) throw new Error("fixture row missing");
    const host = new FirmwareWorkerHost({
      settings: {
        read: async () => reading,
        write: async (_settingId, next) => {
          value = next as number;
          row.rawValue = next;
          return "confirmed";
        },
      },
    });
    const readMessages = await answerFirmwareAsk(
      fakeSession(null),
      { id: 4, method: "settings", params: { action: "read" } },
      host,
    );
    expect(readMessages.some((message) => message.type === "floorSettingsReading")).toBe(true);
    row.rawValue = value;
    const changeMessages = await answerFirmwareAsk(
      fakeSession(null),
      {
        id: 5,
        method: "settings",
        params: { action: "change", settingId: row.identifier, value: 4, expectedValue: 3 },
      },
      host,
    );
    expect(changeMessages.some((message) => message.type === "floorSettingsChange")).toBe(true);
    expect(value).toBe(4);
  });

  it("emits context-bound metronome state and marks only a confirmed change as unsaved", async () => {
    let beats = 4;
    let marked = 0;
    const session = {
      syncEpoch: "connection-1",
      editor: { info: () => null, port: { link: { product: 0x4248 } } },
      markMetronomeChanged: () => {
        marked += 1;
      },
    } as unknown as LiveSessionService;
    const host = new FirmwareWorkerHost({
      metronome: {
        context: () => ({ presetId: "0:1", loadContext: "load-1" }),
        read: async () => ({ source: "preset", beats, accent: true }),
        write: async (_context, nextBeats) => {
          beats = nextBeats;
          return "confirmed";
        },
      },
    });
    const messages = await answerFirmwareAsk(
      session,
      {
        id: 6,
        method: "metronome",
        params: { action: "change", presetId: "0:1", loadContext: "load-1", beats: 6, accent: true },
      },
      host,
    );
    expect(messages.some((message) => message.type === "metronomeChange")).toBe(true);
    expect(messages.some((message) => message.type === "metronome")).toBe(true);
    expect(marked).toBe(1);
  });
});
