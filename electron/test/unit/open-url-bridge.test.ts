import { describe, expect, it } from "vitest";

import {
  liveWorkerOpenUrlReply,
  type LiveWorkerOpenUrlRequest,
} from "../../src/domain/backend/live/liveWorkerProtocol";
import { OpenUrlBridge } from "../../src/main/workers/OpenUrlBridge";

function bridgeWith(timeoutMs: number, posted: LiveWorkerOpenUrlRequest[]): OpenUrlBridge {
  return new OpenUrlBridge({
    post: (request) => posted.push(request),
    timeoutMs,
  });
}

describe("the worker browser-open bridge", () => {
  it("posts a correlated authorize URL and resolves the main-process boolean", async () => {
    const posted: LiveWorkerOpenUrlRequest[] = [];
    const bridge = bridgeWith(1000, posted);
    const pending = bridge.open("https://www.tone3000.com/api/v1/oauth/authorize?state=s");
    expect(posted).toEqual([
      { id: 1, method: "open-url", url: "https://www.tone3000.com/api/v1/oauth/authorize?state=s" },
    ]);
    expect(bridge.handleReply(liveWorkerOpenUrlReply(1, true))).toBe(true);
    await expect(pending).resolves.toBe(true);
    expect(bridge.handleReply(liveWorkerOpenUrlReply(1, false))).toBe(false);
  });

  it("resolves false on timeout and ignores a late reply", async () => {
    const posted: LiveWorkerOpenUrlRequest[] = [];
    const bridge = bridgeWith(10, posted);
    await expect(bridge.open("https://www.tone3000.com/")).resolves.toBe(false);
    expect(bridge.handleReply(liveWorkerOpenUrlReply(posted[0]!.id, true))).toBe(false);
  });

  it("resolves every waiting open with false when cancelled", async () => {
    const posted: LiveWorkerOpenUrlRequest[] = [];
    const bridge = bridgeWith(1000, posted);
    const first = bridge.open("https://www.tone3000.com/one");
    const second = bridge.open("https://www.tone3000.com/two");
    bridge.cancelPending();
    await expect(Promise.all([first, second])).resolves.toEqual([false, false]);
    expect(bridge.handleReply(liveWorkerOpenUrlReply(1, true))).toBe(false);
  });

  it("resolves false when the request cannot be posted", async () => {
    const bridge = new OpenUrlBridge({
      post: () => {
        throw new Error("the main process is gone");
      },
      timeoutMs: 1000,
    });
    await expect(bridge.open("https://www.tone3000.com/")).resolves.toBe(false);
  });
});
