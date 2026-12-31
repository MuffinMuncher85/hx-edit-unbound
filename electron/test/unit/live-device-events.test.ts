import { describe, expect, it } from "vitest";

import { parseUnitNotice } from "../../src/domain/backend/live/liveDeviceEvents";
import {
  bypassNotice,
  completionNotice,
  parameterNotice,
  presetLoadedNotice,
  unknownNotice,
} from "./fixtures/helixNotifications";

describe("Helix notification parser", () => {
  it("decodes the verified parameter and bypass frames", () => {
    expect(parseUnitNotice(parameterNotice(3, 0, 0.1))).toEqual({ kind: "value", slot: 3, index: 0, value: 0.1 });
    expect(parseUnitNotice(bypassNotice(3, true))).toEqual({ kind: "bypass", slot: 3, value: true });
  });

  it("rejects a parameter frame without the model-parameter flag or the required fields", () => {
    const frame = parameterNotice();
    const payload = frame.get(0x6a) as Map<unknown, unknown>;
    const inner = payload.get(0x6a) as Map<unknown, unknown>;
    inner.set(0x1d, false);
    expect(parseUnitNotice(frame).kind).toBe("unknown");
    expect(parseUnitNotice({}).kind).toBe("unknown");
    expect(parseUnitNotice(null).kind).toBe("unknown");
  });

  it("recognises preset, completion and unknown families", () => {
    expect(parseUnitNotice(presetLoadedNotice())).toEqual({ kind: "presetLoaded" });
    expect(parseUnitNotice(completionNotice(12))).toEqual({ kind: "completion", requestSeq: 12 });
    expect(parseUnitNotice(unknownNotice())).toEqual({ kind: "unknown", eventId: 0x7f });
  });
});
