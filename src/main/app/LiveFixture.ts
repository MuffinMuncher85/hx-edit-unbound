// A synthetic live-looking host for the unpackaged Electron smoke. The packaged app can never select it.

import type { ServerMessage } from "../../shared/protocol/messages";
import { TS_LIVE_BOOT, type DemoHostOptions } from "../services/DemoHost";

export const LIVE_FIXTURE_ENV = "HX_UNBOUND_LIVE_FIXTURE";

const FLOOR = {
  rows: [],
  headline: { key: "in-step" },
  chip: { key: "in-step", tone: "ok" },
  can_send: true,
  captures_ready: true,
  ready: true,
  missing: [],
  art: null,
  sends: { overlay: null, scenes: 1, captures: 0 },
  connection: { tools: true, live: true, floor_art: true, usb: true, can_read: true },
};

/** Implements the `liveFixtureRequested` helper in the live fixture module. */
export function liveFixtureRequested(isPackaged: boolean, env: NodeJS.ProcessEnv): boolean {
  return !isPackaged && env[LIVE_FIXTURE_ENV] === "1";
}

/** Implements the `liveFixtureBoot` helper in the live fixture module. */
export function liveFixtureBoot(messages: ServerMessage[]): ServerMessage[] {
  return [
    ...messages.map((message) =>
      message.type === "options" ? { ...message, options: { ...message.options, level: true } } : message,
    ),
    { type: "floor", floor: FLOOR },
  ];
}

/** Implements the `liveFixtureHost` helper in the live fixture module. */
export function liveFixtureHost(): Pick<DemoHostOptions, "bootConfig" | "liveStatus" | "bootTransform"> {
  return {
    bootConfig: TS_LIVE_BOOT,
    /** Implements the `liveStatus` helper in the live fixture module. */
    liveStatus: () => ({ live: true, name: "Fixture Floor", changed: false }),
    bootTransform: liveFixtureBoot,
  };
}
