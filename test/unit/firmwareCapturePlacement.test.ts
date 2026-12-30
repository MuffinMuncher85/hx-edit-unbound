import { describe, expect, it } from "vitest";

import { confirmedPlacement, requiredCaptureStorage } from "../../src/domain/backend/firmware/capturePlacement";
import { historicalCapabilities } from "../../src/domain/backend/firmware/capabilities";
import { profileState } from "../fixtures/floor-firmware/FloorSimulator";

describe("capture placement", () => {
  it("keeps IR slots when no store exists, routes Full to a Full-only store and leaves Lite on IR", () => {
    expect(requiredCaptureStorage(profileState("no-store"), "original").kind).toBe("ir-slot");
    expect(requiredCaptureStorage(profileState("full-only-store"), "full").kind).toBe("store");
    expect(requiredCaptureStorage(profileState("full-only-store"), "original").kind).toBe("ir-slot");
  });

  it("uses the store for every supported kind without ever allowing an IR fallback", () => {
    const state = profileState("all-kinds-store");
    for (const kind of ["original", "light16", "light14", "pedal", "full"] as const) {
      expect(requiredCaptureStorage(state, kind).kind).toBe("store");
    }
  });

  it("refuses unsupported versions, absent capabilities and wrong storage types", () => {
    expect(requiredCaptureStorage(profileState("no-store"), "light16").kind).toBe("blocked");
    const old = historicalCapabilities(profileState("no-store"), "2026-12-30T13:00:00.000Z");
    expect(requiredCaptureStorage(old, "original").kind).toBe("blocked");
    const first = confirmedPlacement(
      profileState("full-only-store"),
      "original",
      { storage: "ir-slot", number: 12 },
      "sim-full-only-store",
    );
    expect(first).toEqual({ kind: "ir-slot", number: 12 });
    expect(
      confirmedPlacement(
        profileState("full-only-store"),
        "full",
        { storage: "ir-slot", number: 12 },
        "sim-full-only-store",
      ).kind,
    ).toBe("blocked");
  });

  it("requires the current connection as the confirmation generation", () => {
    const state = profileState("all-kinds-store");
    expect(confirmedPlacement(state, "original", { storage: "store", number: 9 }, "old-connection").kind).toBe(
      "blocked",
    );
    expect(confirmedPlacement(state, "original", { storage: "store", number: 129 }, "sim-all-kinds-store").kind).toBe(
      "blocked",
    );
  });
});
