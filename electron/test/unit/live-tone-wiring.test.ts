import { describe, expect, it } from "vitest";

import { LiveSessionService } from "../../src/domain/backend/live";
import type { TonePort } from "../../src/domain/backend/session/types";
import type { ServerMessage } from "../../src/shared/protocol/messages";
import { FakeLiveEditor, liveCatalog, liveDefaults, liveSymbolEntries } from "./fixtures/liveSessionFixture";

function fakeTonePort(): { port: TonePort; calls: string[] } {
  const calls: string[] = [];
  const port: TonePort = {
    choose() {
      calls.push("choose");
      return [{ type: "tone", tone: { running: true } }];
    },
    cancel() {
      calls.push("cancel");
      return [{ type: "tone", tone: { running: false } }];
    },
    status: { running: false, done: false },
  };
  return { port, calls };
}

function sessionWith(port?: TonePort): LiveSessionService {
  return new LiveSessionService(liveCatalog(), {
    editor: new FakeLiveEditor(),
    symbolEntries: liveSymbolEntries(),
    defaults: liveDefaults(),
    ...(port ? { ports: { tone: port } } : {}),
  });
}

function ask(session: LiveSessionService, value: unknown): ServerMessage[] {
  const answer = session.handle({ name: "tone", value });
  if (!Array.isArray(answer)) throw new Error("the live session answered asynchronously");
  return answer;
}

describe("the live session tone port", () => {
  it("routes choose, cancel and status through ToneSessionPort", () => {
    const fake = fakeTonePort();
    const session = sessionWith(fake.port);
    expect(ask(session, { do: "choose" })).toEqual([{ type: "tone", tone: { running: true } }]);
    expect(ask(session, { do: "cancel" })).toEqual([{ type: "tone", tone: { running: false } }]);
    const status = ask(session, { do: "status" });
    expect(status[0]?.type).toBe("tone");
    expect(fake.calls).toEqual(["choose", "cancel"]);
  });

  it("reports the unavailable notice when no tone port is wired", () => {
    const session = sessionWith();
    const messages = ask(session, { do: "choose" });
    expect(messages.some((message) => message.type === "notice")).toBe(true);
    expect(messages.map((message) => (message.type === "notice" ? message.text : "")).join("")).toContain(
      "TONE3000 is not available",
    );
  });

  it("routes tray preview asks through an attached live tray port", () => {
    const session = sessionWith();
    const seen: unknown[] = [];
    session.ports.tray = {
      handle(value) {
        seen.push(value);
        return [{ type: "notice", text: "tray handled" }];
      },
    };
    expect(session.handle({ name: "tray", value: { do: "preview" } })).toEqual([
      { type: "notice", text: "tray handled" },
    ]);
    expect(seen).toEqual([{ do: "preview" }]);
  });
});
