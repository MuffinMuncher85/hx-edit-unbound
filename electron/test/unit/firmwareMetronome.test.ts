import { describe, expect, it } from "vitest";

import {
  acceptMetronomeRead,
  confirmMetronomeChange,
  metronomeTileVisible,
  requestMetronomeChange,
  sameMetronomeContext,
} from "../../src/domain/backend/firmware/metronomeState";
import type { MetronomeState } from "../../src/shared/types/metronome";

const initial: MetronomeState = {
  presetId: "preset-a",
  loadContext: "load-1",
  source: "preset",
  beats: 4,
  accent: true,
  status: "fresh",
};

describe("metronome context guard", () => {
  it("does not accept a read or pending change from another preset load", () => {
    const nextContext = { presetId: "preset-a", loadContext: "load-2" };
    expect(sameMetronomeContext(initial, nextContext)).toBe(false);
    const afterRead = acceptMetronomeRead(initial, nextContext, { source: "preset", beats: 6, accent: false });
    expect(afterRead.beats).toBe(6);
    expect(afterRead.pendingChange).toBeUndefined();
    expect(requestMetronomeChange(afterRead, { presetId: "preset-b", loadContext: "load-3" }, 3, false)).toBeNull();
  });

  it("only offers preset edits when Per Preset is on", () => {
    expect(requestMetronomeChange(initial, initial, 3, false)?.pendingChange).toEqual({ beats: 3, accent: false });
    const global = { ...initial, source: "global" as const };
    expect(requestMetronomeChange(global, initial, 3, false)).toBeNull();
  });

  it("keeps a confirmed value unsaved and hides unsupported firmware", () => {
    const confirmed = confirmMetronomeChange(
      { ...initial, pendingChange: { beats: 6, accent: false } },
      initial,
      6,
      false,
    );
    expect(confirmed.status).toBe("unsaved");
    expect(confirmed.beats).toBe(6);
    expect(metronomeTileVisible({ ...initial, source: "unsupported" })).toBe(false);
    expect(metronomeTileVisible({ ...initial, status: "unavailable" })).toBe(false);
  });
});
