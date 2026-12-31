import { describe, expect, it } from "vitest";

import { printf, shown, turn, wide } from "../../src/renderer/shared/controls/format";
import { createLivePoller } from "../../src/renderer/shared/host/useLiveStatus";
import { createHostBridge } from "../../src/renderer/shared/host/useHostBridge";
import type { ServerMessage } from "../../src/shared/protocol/messages";

describe("shared value formatting", () => {
  const catalog = {
    controls: {
      list: { isDiscrete: true, format: ["Low", "High"] },
      percent: { format: "%.1f", formatUnits: "%" },
    },
  };

  it("formats printf tokens and display lists", () => {
    expect(printf("%+.1f", 2)).toBe("+2.0");
    expect(shown(catalog, { id: "x", display: "list" }, 1)).toBe("High");
    expect(shown(catalog, { id: "Index", display: "percent" }, 0.5, (value) => `slot ${value}`)).toBe("slot 0.5");
  });

  it("scales wide ranges logarithmically", () => {
    expect(wide({ min: 1, max: 100 })).toBe(true);
    expect(turn({ min: 1, max: 100 }, 10)).toBe(Math.log(10) / Math.log(100));
  });
});

describe("host bridge", () => {
  it("queues messages until a receiver subscribes and posts asks", () => {
    const posted: string[] = [];
    const host = {
      addEventListener: () => {},
      removeEventListener: () => {},
      postMessage: (raw: string) => {
        posted.push(raw);
      },
    };
    const bridge = createHostBridge(host as never);
    const first = { type: "notice", text: "one" } as ServerMessage;
    bridge.deliver(first);
    const seen: ServerMessage[] = [];
    const release = bridge.setReceiver((message) => seen.push(message));
    expect(seen).toEqual([first]);
    bridge.ask("select", 2);
    expect(posted).toEqual(['{"name":"select","value":2}']);
    release();
  });

  it("forwards the live status and boot reload through the host IPC surface", async () => {
    let statusCalls = 0;
    let bootCalls = 0;
    const host = {
      addEventListener: () => {},
      removeEventListener: () => {},
      postMessage: () => {},
      liveStatus: async () => {
        statusCalls += 1;
        return { live: true };
      },
      reloadBoot: async () => {
        bootCalls += 1;
        return [] as ServerMessage[];
      },
    };
    const bridge = createHostBridge(host as never);
    expect(await bridge.liveStatus()).toEqual({ live: true });
    expect(await bridge.reloadBoot()).toEqual([]);
    expect([statusCalls, bootCalls]).toEqual([1, 1]);
  });
});

describe("live poller", () => {
  it("loads boot messages after the unit change is seen", async () => {
    const calls: string[] = [];
    const received: ServerMessage[] = [];
    const states: Array<{ name?: string }> = [];
    let status = {
      live: true,
      model: "Helix Floor",
      setlist: 0,
      preset: 0,
      name: "Test Preset",
      modified: false,
      changed: false,
    };
    const boot = [{ type: "state", state: { preset: { setlist: 0, number: 1, name: "Second Preset" } } }];
    const liveStatus = async () => {
      calls.push("live");
      return status;
    };
    const reloadBoot = async () => {
      calls.push("boot");
      return boot as unknown as ServerMessage[];
    };
    let tick: (() => void) | undefined;
    const poller = createLivePoller({
      receive: (message) => received.push(message),
      liveStatus,
      reloadBoot,
      onStatus: (next) => states.push(next),
      setIntervalImpl: (callback) => {
        tick = callback;
        return 1;
      },
      clearIntervalImpl: () => {},
    });
    const flush = async (): Promise<void> => {
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
    };
    poller.start();
    await flush();
    expect(calls).toEqual(["live"]);
    expect(received).toEqual([]);
    status = { ...status, preset: 1, name: "Second Preset", changed: true };
    tick?.();
    await flush();
    expect(calls).toEqual(["live", "live", "boot"]);
    expect(received).toEqual(boot as unknown as ServerMessage[]);
    expect(states[states.length - 1]?.name).toMatch(/Second Preset/);
    status = { ...status, changed: false };
    const before = calls.length;
    tick?.();
    await flush();
    expect(calls.slice(before)).toEqual(["live"]);
    poller.stop();
  });
});
