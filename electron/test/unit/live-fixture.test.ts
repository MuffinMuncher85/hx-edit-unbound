import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  LIVE_FIXTURE_ENV,
  liveFixtureBoot,
  liveFixtureHost,
  liveFixtureRequested,
} from "../../src/main/app/LiveFixture";

describe("unpackaged live fixture", () => {
  it("is selectable only in an unpackaged run", () => {
    expect(liveFixtureRequested(false, { [LIVE_FIXTURE_ENV]: "1" })).toBe(true);
    expect(liveFixtureRequested(true, { [LIVE_FIXTURE_ENV]: "1" })).toBe(false);
    expect(liveFixtureRequested(false, {})).toBe(false);
  });

  it("is wired only from the unpackaged composition path", () => {
    expect(readFileSync(resolve("src/main/app/Application.ts"), "utf8")).toContain("liveFixtureRequested");
    expect(readFileSync(resolve("src/main/app/ApplicationSession.ts"), "utf8")).toContain("liveFixtureRequested");
  });

  it("looks live and adds the Level/Floor surfaces to boot state", () => {
    const host = liveFixtureHost();
    expect(host.bootConfig).toEqual({ demo: false, live: true });
    expect(host.liveStatus?.()).toMatchObject({ live: true, name: "Fixture Floor" });
    const boot = host.bootTransform?.([
      { type: "options", options: { layout: "stage" } },
      { type: "notice", text: "ready" },
    ]) as { type: string; options?: Record<string, unknown>; floor?: Record<string, unknown> }[];
    expect(boot).toHaveLength(3);
    expect(boot.find((message) => message.type === "options")?.options).toMatchObject({ level: true });
    expect(boot.find((message) => message.type === "floor")?.floor).toMatchObject({ ready: true, can_send: true });
  });
});
