import { describe, expect, it } from "vitest";

import { parseFirmwareWorkerRequest } from "../../src/domain/backend/firmware/workerProtocol";

describe("firmware worker protocol", () => {
  const capture = {
    captureId: "amp-a",
    version: "original",
    contentIdentity: "a".repeat(64),
    ampId: "0a11ce01",
  };
  const request = {
    requestId: "req-1",
    connectionId: "sim-all-kinds-store",
    source: "library",
    capture,
    mode: "install",
  };
  const permanent = {
    id: 8,
    method: "permanent-capture",
    params: {
      request,
      address: { storage: "store", number: 3 },
      name: "Amp",
      data: new Uint8Array([1, 2, 3]),
    },
  };

  it("accepts capability and capture requests with binary capture data", () => {
    expect(parseFirmwareWorkerRequest({ id: 1, method: "capabilities" })?.method).toBe("capabilities");
    const parsed = parseFirmwareWorkerRequest({
      id: 2,
      method: "capture-store",
      params: { action: "upload", kind: "original", number: 4, data: new Uint8Array([1, 2]), name: "Amp" },
    });
    expect(parsed?.method).toBe("capture-store");
  });

  it("refuses missing replacement targets, oversized numbers and incomplete metronome context", () => {
    expect(
      parseFirmwareWorkerRequest({
        id: 1,
        method: "capture-store",
        params: { action: "replace", data: new Uint8Array([1]) },
      }),
    ).toBeNull();
    expect(
      parseFirmwareWorkerRequest({
        id: 1,
        method: "capture-store",
        params: { action: "upload", number: 129, data: new Uint8Array([1]) },
      }),
    ).toBeNull();
    expect(
      parseFirmwareWorkerRequest({ id: 1, method: "metronome", params: { action: "change", presetId: "p", beats: 4 } }),
    ).toBeNull();
  });

  it("requires the observed setting when asking for a change", () => {
    expect(
      parseFirmwareWorkerRequest({ id: 3, method: "settings", params: { action: "change", settingId: "x" } }),
    ).toBeNull();
    expect(
      parseFirmwareWorkerRequest({
        id: 4,
        method: "settings",
        params: { action: "change", settingId: "x", value: 2, expectedValue: 1 },
      })?.method,
    ).toBe("settings");
  });

  it("accepts a complete permanent install and requires a resolved address", () => {
    expect(parseFirmwareWorkerRequest(permanent)?.method).toBe("permanent-capture");
    expect(
      parseFirmwareWorkerRequest({ ...permanent, params: { ...permanent.params, address: undefined } }),
    ).toBeNull();
    expect(
      parseFirmwareWorkerRequest({
        ...permanent,
        params: {
          ...permanent.params,
          request: { ...request, chosenAddress: { storage: "store", number: 3 } },
        },
      }),
    ).toBeNull();
  });

  it("requires an observed address and identity for permanent replace/remove", () => {
    const replace = {
      ...request,
      mode: "replace",
      chosenAddress: { storage: "store", number: 3 },
      expectedIdentity: "b".repeat(32),
    };
    expect(
      parseFirmwareWorkerRequest({
        ...permanent,
        params: { ...permanent.params, request: replace },
      })?.method,
    ).toBe("permanent-capture");
    expect(
      parseFirmwareWorkerRequest({
        ...permanent,
        params: { ...permanent.params, request: { ...replace, expectedIdentity: undefined } },
      }),
    ).toBeNull();
    expect(
      parseFirmwareWorkerRequest({
        ...permanent,
        params: { ...permanent.params, request: { ...replace, chosenAddress: { storage: "store", number: 4 } } },
      }),
    ).toBeNull();
  });

  it("rejects permanent payloads, unexpected fields and malformed context", () => {
    expect(parseFirmwareWorkerRequest({ ...permanent, params: { ...permanent.params, data: undefined } })).toBeNull();
    expect(parseFirmwareWorkerRequest({ ...permanent, params: { ...permanent.params, extra: true } })).toBeNull();
    expect(
      parseFirmwareWorkerRequest({
        ...permanent,
        params: { ...permanent.params, request: { ...request, auditionId: "" } },
      }),
    ).toBeNull();
    expect(
      parseFirmwareWorkerRequest({
        ...permanent,
        params: {
          ...permanent.params,
          request: { ...request, targetBlock: { dsp: 2, id: "block1" } },
        },
      }),
    ).toBeNull();
  });

  it("accepts explicit version/Full intents and rejects missing version identities", () => {
    const version = {
      action: "version-upload",
      kind: "light16",
      number: 3,
      ampId: "0a11ce01",
      name: "Amp",
      data: new Uint8Array([1]),
    };
    expect(parseFirmwareWorkerRequest({ id: 9, method: "capture-store", params: version })?.method).toBe(
      "capture-store",
    );
    expect(
      parseFirmwareWorkerRequest({ id: 9, method: "capture-store", params: { ...version, ampId: undefined } }),
    ).toBeNull();
    expect(
      parseFirmwareWorkerRequest({ id: 9, method: "capture-store", params: { ...version, number: undefined } }),
    ).toBeNull();
    expect(
      parseFirmwareWorkerRequest({
        id: 9,
        method: "capture-store",
        params: {
          action: "full-upload",
          kind: "full",
          number: 2,
          ampId: "0a11ce01",
          name: "Amp",
          data: new Uint8Array([1]),
        },
      }),
    ).toBeNull();
    expect(
      parseFirmwareWorkerRequest({
        id: 9,
        method: "capture-store",
        params: {
          action: "full-upload",
          kind: "full",
          number: 2,
          ampId: "0a11ce01",
          name: "Amp",
          data: new Uint8Array([1]),
          layout: "8c35131c",
          versionMap: "8c35131c",
        },
      })?.method,
    ).toBe("capture-store");
  });
});
