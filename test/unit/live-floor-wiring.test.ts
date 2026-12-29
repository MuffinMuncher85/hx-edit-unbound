import { describe, expect, it, vi } from "vitest";

import { LiveSessionService } from "../../src/domain/backend/live";
import type { LiveHost } from "../../src/domain/backend/live/liveTypes";
import type { ServerMessage } from "../../src/shared/protocol/messages";
import { portAction } from "../../src/domain/backend/live/livePortActions";
import { FakeLiveEditor, liveCatalog, liveDefaults, liveSymbolEntries } from "./fixtures/liveSessionFixture";

function fakeFloor() {
  return {
    handle: vi.fn((): ServerMessage[] => [{ type: "notice", text: "floor action" }]),
    saveLook: vi.fn((): ServerMessage[] => [{ type: "notice", text: "saved look" }]),
    messages: vi.fn((): ServerMessage[] => [{ type: "floor", floor: { changed: true } }]),
  };
}

describe("Floor wiring through the live session", () => {
  it("routes floor and lookSave actions, including the decision value", async () => {
    const floor = fakeFloor();
    const host = { ports: { floor } } as unknown as LiveHost;
    expect(await portAction(host, "floor", { do: "send", discard: true })).toEqual([
      { type: "notice", text: "floor action" },
    ]);
    expect(floor.handle).toHaveBeenCalledWith({ do: "send", discard: true });
    expect(await portAction(host, "lookSave", { discard: true })).toEqual([{ type: "notice", text: "saved look" }]);
    expect(floor.saveLook).toHaveBeenCalledWith({ discard: true });
  });

  it("emits changed Floor state after a look change", async () => {
    const catalog = liveCatalog();
    catalog.scenes = { studio: {} };
    const floor = fakeFloor();
    const session = new LiveSessionService(catalog, {
      editor: new FakeLiveEditor(),
      symbolEntries: liveSymbolEntries(),
      defaults: liveDefaults(),
      ports: { floor },
    });
    const messages = await session.handle({
      name: "look",
      value: { scope: "default", category: "default", scene: "studio" },
    });
    expect(messages[0]?.type).toBe("look");
    expect(messages.some((message) => message.type === "floor")).toBe(true);
    expect(floor.messages).toHaveBeenCalledWith(true);
  });
});
