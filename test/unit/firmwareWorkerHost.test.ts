import { describe, expect, it } from "vitest";

import type { LiveSessionService } from "../../src/domain/backend/live";
import { FirmwareWorkerHost, answerFirmwareAsk } from "../../src/main/workers/FirmwareWorkerHost";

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

  it("refuses an operation whose hardware adapter is not wired yet", async () => {
    const response = await new FirmwareWorkerHost().handle(fakeSession(null), {
      id: 2,
      method: "settings",
      params: { action: "read" },
    });
    expect(response).toMatchObject({ ok: true, result: "refused" });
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
});
