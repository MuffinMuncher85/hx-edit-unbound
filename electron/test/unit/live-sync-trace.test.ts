import { describe, expect, it, vi } from "vitest";

import { createLiveSyncTrace, traceAppliedState } from "../../src/domain/backend/live/liveSyncTrace";

describe("live sync timing trace", () => {
  it("emits timestamped stage lines only when enabled", () => {
    const lines: string[] = [];
    const trace = createLiveSyncTrace(true, (line) => lines.push(line));
    trace.mark("input", "0:block0:Drive");
    expect(lines[0]).toContain("HX_UNBOUND_LIVE_TRACE");
    expect(lines[0]).toContain(" input 0:block0:Drive");

    const quiet = createLiveSyncTrace(false, (line) => lines.push(line));
    quiet.mark("write", "ignored");
    expect(lines).toHaveLength(1);
    expect(quiet.enabled).toBe(false);
  });

  it("does not log renderer-applied state unless the diagnostic flag travelled with it", () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => undefined);
    try {
      traceAppliedState({ liveTrace: true, epoch: "live-1", revision: 7 });
      expect(debug).toHaveBeenCalledWith(expect.stringContaining(" applied epoch=live-1 revision=7"));
      debug.mockClear();
      traceAppliedState({ epoch: "live-1", revision: 7 });
      expect(debug).not.toHaveBeenCalled();
    } finally {
      debug.mockRestore();
    }
  });
});
