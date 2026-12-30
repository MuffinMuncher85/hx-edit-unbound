import { describe, expect, it } from "vitest";

import {
  isLiveWorkerResponse,
  liveWorkerFailure,
  liveWorkerOpenUrlReply,
  liveWorkerSuccess,
  parseLiveWorkerEvent,
  parseLiveWorkerOpenUrlReply,
  parseLiveWorkerOpenUrlRequest,
  parseLiveWorkerRequest,
} from "../../src/domain/backend/live/liveWorkerProtocol";

describe("the live worker protocol", () => {
  it("parses the typed requests the client sends", () => {
    expect(
      parseLiveWorkerRequest({
        id: 1,
        method: "open",
        options: {
          resources: "/res",
          rendererRoot: "/renderer",
          backendRoot: "/backend",
          env: { HX_EDIT_RES: "/res" },
        },
      }),
    ).toEqual({
      id: 1,
      method: "open",
      options: { resources: "/res", rendererRoot: "/renderer", backendRoot: "/backend", env: { HX_EDIT_RES: "/res" } },
    });
    expect(parseLiveWorkerRequest({ id: 2, method: "ask", request: { name: "tempo", value: 130 } })).toEqual({
      id: 2,
      method: "ask",
      request: { name: "tempo", value: 130 },
    });
    expect(parseLiveWorkerRequest({ id: 3, method: "poll" })).toEqual({ id: 3, method: "poll" });
    expect(parseLiveWorkerRequest({ id: 31, method: "boot" })).toEqual({ id: 31, method: "boot" });
    expect(parseLiveWorkerRequest({ id: 4, method: "preset" })).toEqual({ id: 4, method: "preset" });
    expect(parseLiveWorkerRequest({ id: 5, method: "import-document", document: { format: "x" } })).toEqual({
      id: 5,
      method: "import-document",
      document: { format: "x" },
    });
  });

  it("parses native import/export, status and close, and rejects malformed requests", () => {
    const bytes = new Uint8Array([1, 2, 3]);
    expect(parseLiveWorkerRequest({ id: 6, method: "import-native", data: bytes, filename: "a.hlx" })).toEqual({
      id: 6,
      method: "import-native",
      data: bytes,
      filename: "a.hlx",
    });
    expect(parseLiveWorkerRequest({ id: 7, method: "export-native", suffix: ".hlx" })).toEqual({
      id: 7,
      method: "export-native",
      suffix: ".hlx",
    });
    expect(parseLiveWorkerRequest({ id: 8, method: "status" })).toEqual({ id: 8, method: "status" });
    expect(parseLiveWorkerRequest({ id: 9, method: "close" })).toEqual({ id: 9, method: "close" });
    expect(parseLiveWorkerRequest({ id: 10, method: "import-nam", data: bytes, filename: "capture.nam" })).toEqual({
      id: 10,
      method: "import-nam",
      data: bytes,
      filename: "capture.nam",
    });
    expect(parseLiveWorkerRequest({ id: 11, method: "import-capture", data: bytes, filename: "capture.nam" })).toEqual({
      id: 11,
      method: "import-capture",
      data: bytes,
      filename: "capture.nam",
    });
    expect(parseLiveWorkerRequest({ id: 12, method: "import-ir", data: bytes, filename: "impulse.wav" })).toEqual({
      id: 12,
      method: "import-ir",
      data: bytes,
      filename: "impulse.wav",
    });
    expect(parseLiveWorkerRequest({ id: 13, method: "import-picture", value: { id: "abc", data: "AA==" } })).toEqual({
      id: 13,
      method: "import-picture",
      value: { id: "abc", data: "AA==" },
    });
    expect(parseLiveWorkerRequest({ id: 14, method: "export-nam", identity: "a".repeat(64) })).toEqual({
      id: 14,
      method: "export-nam",
      identity: "a".repeat(64),
    });
    expect(parseLiveWorkerRequest({ id: 15, method: "library-view" })).toEqual({ id: 15, method: "library-view" });
    expect(parseLiveWorkerRequest({ id: "x", method: "poll" })).toBeNull();
    expect(parseLiveWorkerRequest({ id: 1, method: "nope" })).toBeNull();
    expect(parseLiveWorkerRequest({ id: 1, method: "import-native", data: "x", filename: "a.hlx" })).toBeNull();
    expect(parseLiveWorkerRequest({ id: 1, method: "import-nam", data: "x", filename: "a.nam" })).toBeNull();
    expect(parseLiveWorkerRequest({ id: 1, method: "export-nam", identity: 4 })).toBeNull();
    expect(parseLiveWorkerRequest({ id: 1, method: "open", options: { resources: 1, rendererRoot: "/r" } })).toBeNull();
    expect(
      parseLiveWorkerRequest({
        id: 1,
        method: "open",
        options: { resources: "/r", rendererRoot: "/r", env: { A: 1 } },
      }),
    ).toBeNull();
  });

  it("recognises the success and failure envelopes", () => {
    const success = liveWorkerSuccess(4, "status", { live: true });
    expect(isLiveWorkerResponse(success)).toBe(true);
    const failure = liveWorkerFailure(4, "status", "LIVE_ERROR", "no unit");
    expect(isLiveWorkerResponse(failure)).toBe(true);
    expect(isLiveWorkerResponse({ id: 4, ok: false, method: "status" })).toBe(false);
    expect(isLiveWorkerResponse({ id: 4, ok: true, method: "status" })).toBe(false);
  });

  it("parses the worker-to-main browser-open request and its reply", () => {
    const url = "https://www.tone3000.com/api/v1/oauth/authorize?state=s";
    expect(parseLiveWorkerOpenUrlRequest({ id: 21, method: "open-url", url })).toEqual({
      id: 21,
      method: "open-url",
      url,
    });
    expect(parseLiveWorkerOpenUrlRequest({ id: 21, method: "open-url", url: "" })).toBeNull();
    expect(parseLiveWorkerOpenUrlRequest({ id: 21, method: "open-url" })).toBeNull();
    expect(parseLiveWorkerOpenUrlRequest({ id: "x", method: "open-url", url })).toBeNull();
    expect(liveWorkerOpenUrlReply(21, true)).toEqual({ id: 21, ok: true, method: "open-url", payload: true });
    expect(parseLiveWorkerOpenUrlReply({ id: 21, ok: true, method: "open-url", payload: false })).toEqual({
      id: 21,
      ok: true,
      method: "open-url",
      payload: false,
    });
    expect(parseLiveWorkerOpenUrlReply({ id: 21, ok: true, method: "open-url", payload: "yes" })).toBeNull();
    expect(parseLiveWorkerOpenUrlReply({ id: 21, ok: false, method: "open-url", payload: true })).toBeNull();
  });
});

describe("live worker events", () => {
  it("parses a live event and rejects malformed ones", () => {
    expect(parseLiveWorkerEvent({ method: "live-event", messages: [{ type: "notice", text: "changed" }] })).toEqual({
      method: "live-event",
      messages: [{ type: "notice", text: "changed" }],
    });
    expect(parseLiveWorkerEvent({ method: "live-event", messages: [] })).toEqual({
      method: "live-event",
      messages: [],
    });
    expect(parseLiveWorkerEvent({ method: "live-event", messages: "no" })).toBeNull();
    expect(parseLiveWorkerEvent({ method: "live-event", messages: [{ no: "type" }] })).toBeNull();
    expect(parseLiveWorkerEvent({ id: 3, method: "live-event", messages: [] })).toBeNull();
  });
});
