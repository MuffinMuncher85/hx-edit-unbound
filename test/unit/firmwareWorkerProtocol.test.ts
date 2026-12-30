import { describe, expect, it } from "vitest";

import { parseFirmwareWorkerRequest } from "../../src/domain/backend/firmware/workerProtocol";

describe("firmware worker protocol", () => {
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
});
