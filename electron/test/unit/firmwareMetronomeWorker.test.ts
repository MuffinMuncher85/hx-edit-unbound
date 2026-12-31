import { describe, expect, it } from "vitest";

import { FloorMetronomeService } from "../../src/main/services/floor/FloorMetronomeService";
import {
  FloorMetronomeWorker,
  type FloorMetronomePort,
  type FloorMetronomeRead,
} from "../../src/main/services/floor/FloorMetronomeWorker";
import type { MetronomeContext } from "../../src/domain/backend/firmware/metronomeState";
import type { MetronomeState } from "../../src/shared/types/metronome";

interface FakePortOptions {
  source?: "preset" | "global" | "unsupported";
  beats?: number;
  accent?: boolean;
  read?: () => Promise<"transition" | "unsupported" | { source: "preset" | "global"; beats: number; accent: boolean }>;
  write?: (
    context: MetronomeContext,
    beats: number,
    accent: boolean,
  ) => Promise<"confirmed" | "refused" | "transition" | "unknown">;
}

function fakePort(
  change: (next: MetronomeContext) => void,
  options: FakePortOptions = {},
): FloorMetronomePort & {
  writes: [string, number, boolean][];
  setContext(next: MetronomeContext): void;
  change: (next: MetronomeContext) => void;
} {
  let context: MetronomeContext = { presetId: "preset-a", loadContext: "load-1" };
  const writes: [string, number, boolean][] = [];
  /** Returns the scripted reading for this fake device. */
  const defaultRead = async (): Promise<FloorMetronomeRead> => {
    if (options.source === "unsupported") return "unsupported";
    return {
      source: options.source === "global" ? "global" : "preset",
      beats: options.beats ?? 4,
      accent: options.accent ?? true,
    };
  };
  return {
    writes,
    setContext(next: MetronomeContext) {
      context = next;
    },
    context: () => context,
    read: options.read ? options.read : defaultRead,
    write: async (at: MetronomeContext, beats: number, accent: boolean) => {
      writes.push([`${at.presetId}:${at.loadContext}`, beats, accent]);
      if (options.write) return options.write(at, beats, accent);
      return "confirmed";
    },
    change,
  };
}

const expected = { presetId: "preset-a", loadContext: "load-1" };

describe("Floor metronome worker", () => {
  it("accepts a fresh read only for its own preset and load context", async () => {
    const port = fakePort(() => undefined);
    const result = await new FloorMetronomeWorker(port).read({ action: "read", ...expected });
    expect(result.result).toBe("confirmed");
    expect(result.state).toMatchObject({ source: "preset", beats: 4, accent: true, status: "fresh" });
    port.setContext({ presetId: "preset-b", loadContext: "load-2" });
    const stale = await new FloorMetronomeWorker(port).read({ action: "read", ...expected });
    expect(stale.result).toBe("cancelled");
    expect(stale.state).toBeUndefined();
  });

  it("drops a read reply if the preset switches while the reply is delayed", async () => {
    let release: (value: { source: "preset"; beats: number; accent: boolean }) => void = () => undefined;
    const delayed = new Promise<{ source: "preset"; beats: number; accent: boolean }>((resolve) => {
      release = resolve;
    });
    const port = fakePort(() => undefined, { read: () => delayed });
    const pending = new FloorMetronomeWorker(port).read({ action: "read", ...expected });
    port.setContext({ presetId: "preset-b", loadContext: "load-2" });
    release({ source: "preset", beats: 8, accent: false });
    const result = await pending;
    expect(result.result).toBe("cancelled");
    expect(result.state).toBeUndefined();
  });

  it("does not offer a write when the global values are in force", async () => {
    const port = fakePort(() => undefined, { source: "global" });
    const result = await new FloorMetronomeWorker(port).change(
      { action: "change", ...expected, beats: 6, accent: false },
      null,
    );
    expect(result.result).toBe("refused");
    expect(result.reason).toContain("Per Preset");
    expect(port.writes).toHaveLength(0);
  });

  it("requires the value shown and confirms through a read-back", async () => {
    let beats = 4;
    let accent = true;
    const port = fakePort(() => undefined, {
      read: async () => ({ source: "preset", beats, accent }),
      write: async (_context, nextBeats, nextAccent) => {
        beats = nextBeats;
        accent = nextAccent;
        return "confirmed";
      },
    });
    const seen: MetronomeState = { ...expected, source: "preset", beats: 4, accent: true, status: "fresh" };
    const worker = new FloorMetronomeWorker(port);
    const stale = await worker.change(
      { action: "change", ...expected, beats: 6, accent: false, expectedValue: "4:true" },
      seen,
    );
    expect(stale.result).toBe("confirmed");
    expect(port.writes).toHaveLength(1);
    expect(stale.state?.status).toBe("unsaved");
    const refused = await worker.change(
      { action: "change", ...expected, beats: 7, accent: false, expectedValue: "4:true" },
      stale.state ?? null,
    );
    expect(refused.result).toBe("refused");
    expect(port.writes).toHaveLength(1);
  });

  it("rechecks the context immediately before writing and after a delayed reply", async () => {
    let release: (value: "confirmed") => void = () => undefined;
    const writing = new Promise<"confirmed">((resolve) => {
      release = resolve;
    });
    let started: () => void = () => undefined;
    const entered = new Promise<void>((resolve) => {
      started = resolve;
    });
    const port = fakePort(() => undefined, {
      write: () => {
        started();
        return writing;
      },
    });
    const pending = new FloorMetronomeWorker(port).change(
      { action: "change", ...expected, beats: 6, accent: false },
      null,
    );
    await entered;
    port.setContext({ presetId: "preset-b", loadContext: "load-2" });
    release("confirmed");
    const result = await pending;
    expect(result.result).toBe("cancelled");
    expect(result.state?.status).toBe("fresh");
    expect(port.writes).toHaveLength(1);
  });

  it("does not write when the preset changes during the initial read", async () => {
    let release: (value: "transition") => void = () => undefined;
    const read = new Promise<"transition">((resolve) => {
      release = resolve;
    });
    const port = fakePort(() => undefined, { read: () => read });
    const pending = new FloorMetronomeWorker(port).change(
      { action: "change", ...expected, beats: 6, accent: false },
      null,
    );
    port.setContext({ presetId: "preset-b", loadContext: "load-2" });
    release("transition");
    const result = await pending;
    expect(result.result).toBe("cancelled");
    expect(port.writes).toHaveLength(0);
  });

  it("reports unchanged without writing", async () => {
    const port = fakePort(() => undefined, { source: "preset", beats: 4, accent: true });
    const result = await new FloorMetronomeWorker(port).change(
      { action: "change", ...expected, beats: 4, accent: true },
      null,
    );
    expect(result.result).toBe("unchanged");
    expect(port.writes).toHaveLength(0);
  });

  it("hides unsupported firmware and keeps an uncertain write unconfirmed", async () => {
    const unsupported = await new FloorMetronomeWorker(fakePort(() => undefined, { source: "unsupported" })).read({
      action: "read",
      ...expected,
    });
    expect(unsupported.state).toMatchObject({ source: "unsupported", status: "unavailable" });
    const port = fakePort(() => undefined, { write: async () => "unknown" });
    const unknown = await new FloorMetronomeWorker(port).change(
      { action: "change", ...expected, beats: 6, accent: false },
      null,
    );
    expect(unknown.result).toBe("unknown");
    expect(unknown.state?.status).toBe("fresh");
  });
});

describe("Floor metronome coordinator", () => {
  it("publishes context-bound readings and change outcomes, and keeps state scoped to the same context", async () => {
    const port = fakePort(() => undefined);
    let beats = 4;
    let accent = true;
    port.read = async () => ({ source: "preset", beats, accent });
    port.write = async (_context, nextBeats, nextAccent) => {
      beats = nextBeats;
      accent = nextAccent;
      return "confirmed";
    };
    const messages: string[] = [];
    const service = new FloorMetronomeService(port, (message) => messages.push(message.type));
    const read = await service.refresh({ action: "read", ...expected });
    expect(read.state?.status).toBe("fresh");
    expect(service.currentState("preset-a", "load-1")).not.toBeNull();
    expect(service.currentState("preset-b", "load-1")).toBeNull();
    const changed = await service.change({ action: "change", ...expected, beats: 6, accent: false });
    expect(changed.state?.status).toBe("unsaved");
    expect(messages).toEqual(["metronome", "metronome", "metronomeChange"]);
  });
});
