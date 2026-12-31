import { describe, expect, it } from "vitest";

import {
  confirmedPlacement,
  planPermanentCapture,
  requiredCaptureStorage,
} from "../../src/domain/backend/firmware/capturePlacement";
import { historicalCapabilities } from "../../src/domain/backend/firmware/capabilities";
import { profileState } from "../fixtures/floor-firmware/FloorSimulator";
import type { CaptureStoreInfo, CaptureVersionRef, StoreEntry, StoreList } from "../../src/shared/types/floorCapture";
import type { FirmwareCapabilityState } from "../../src/shared/types/floorFirmware";

const info: CaptureStoreInfo = {
  format: 2,
  slots: 128,
  fileMax: 128,
  putMax: 960,
  mounted: true,
  blank: false,
  free: 127,
  armed: false,
  layout: "8c35131c",
  versionMap: "8c35131c",
  versionRegion: { format: 1, mounted: true, blank: false, free: 639 },
};

const capture: CaptureVersionRef = {
  captureId: "amp-a",
  version: "original",
  contentIdentity: "a".repeat(64),
  ampId: "amp-a",
};

function entry(number: number, version: StoreEntry["kind"], identity = "b".repeat(32), ampId = "amp-a"): StoreEntry {
  return {
    number,
    version,
    kind: version,
    name: "Amp",
    identity,
    ampId,
    ...(version === "full" ? { place: 5 } : { place: 1 }),
  };
}

function storeState(versionRegion = false): FirmwareCapabilityState {
  const state = profileState("all-kinds-store");
  if (state.status !== "current") throw new Error("the all-kinds profile must be current");
  return {
    status: "current",
    capabilities: {
      ...state.capabilities,
      captureStore: { ...state.capabilities.captureStore, ...(versionRegion ? { versionRegion: true } : {}) },
    },
  };
}

function inventory(entries: StoreEntry[], connectionId = "sim-all-kinds-store"): StoreList {
  return {
    connectionId,
    entries,
    complete: true,
    ...(entries.some((item) => item.place) ? { versionRegion: true } : {}),
  };
}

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

  it("allocates a free store number, keeps an existing matching location, and refuses a Full without layout", () => {
    const state = storeState();
    expect(planPermanentCapture({ state, capture, mode: "install", info, inventory: inventory([]) })).toEqual({
      kind: "install",
      address: { storage: "store", number: 1 },
    });
    const existing = entry(7, "original", capture.contentIdentity);
    expect(planPermanentCapture({ state, capture, mode: "install", info, inventory: inventory([existing]) })).toEqual({
      kind: "unchanged",
      address: { storage: "store", number: 7 },
      reason: expect.any(String),
    });
    expect(
      planPermanentCapture({
        state,
        capture: { ...capture, version: "full" },
        mode: "install",
        info: { ...info, layout: undefined, versionMap: undefined },
        inventory: inventory([]),
      }).kind,
    ).toBe("refused");
  });

  it("keeps no-store captures in User IR slots and refuses store-only destinations", () => {
    const state = profileState("no-store");
    expect(planPermanentCapture({ state, capture, mode: "install", irSlots: [] })).toEqual({
      kind: "install",
      address: { storage: "ir-slot", number: 1 },
    });
    expect(
      planPermanentCapture({
        state,
        capture,
        mode: "install",
        irSlots: [{ number: 4, identity: capture.contentIdentity }],
      }),
    ).toMatchObject({ kind: "unchanged", address: { storage: "ir-slot", number: 4 } });
    expect(
      planPermanentCapture({
        state,
        capture,
        mode: "replace",
        chosenAddress: { storage: "store", number: 1 },
        expectedIdentity: "x",
      }).kind,
    ).toBe("refused");
  });

  it("refuses historical, stale, incomplete and subtly mismatched store facts", () => {
    const state = storeState();
    const old = historicalCapabilities(state, "2026-12-30T13:00:00.000Z");
    expect(planPermanentCapture({ state: old, capture, mode: "install", info, inventory: inventory([]) }).kind).toBe(
      "refused",
    );
    expect(
      planPermanentCapture({ state, capture, mode: "install", info, inventory: inventory([], "old-connection") }).kind,
    ).toBe("refused");
    expect(
      planPermanentCapture({ state, capture, mode: "install", info, inventory: { ...inventory([]), complete: false } })
        .kind,
    ).toBe("refused");
    expect(
      planPermanentCapture({
        state,
        capture: { ...capture, version: "full" },
        mode: "install",
        info: { ...info, layout: "" },
        inventory: inventory([]),
      }).kind,
    ).toBe("refused");
  });

  it("requires observed address and occupant for replace/remove and refuses a changed occupant", () => {
    const state = storeState();
    const existing = entry(4, "original", "b".repeat(32));
    expect(
      planPermanentCapture({
        state,
        capture,
        mode: "replace",
        chosenAddress: { storage: "store", number: 4 },
        expectedIdentity: "b".repeat(32),
        info,
        inventory: inventory([existing]),
      }),
    ).toEqual({ kind: "replace", address: { storage: "store", number: 4 }, expectedIdentity: "b".repeat(32) });
    expect(
      planPermanentCapture({
        state,
        capture,
        mode: "replace",
        chosenAddress: { storage: "store", number: 4 },
        expectedIdentity: "c".repeat(32),
        info,
        inventory: inventory([existing]),
      }).kind,
    ).toBe("refused");
    expect(
      planPermanentCapture({
        state,
        capture,
        mode: "replace",
        chosenAddress: { storage: "ir-slot", number: 4 },
        expectedIdentity: "b".repeat(32),
        info,
        inventory: inventory([existing]),
      }).kind,
    ).toBe("refused");
    expect(planPermanentCapture({ state, capture, mode: "remove", info, inventory: inventory([existing]) }).kind).toBe(
      "refused",
    );
  });

  it("shares a version-region number only with the same amplifier and never treats Full as a Lite sibling", () => {
    const state = storeState(true);
    const entries = [entry(3, "original", "b".repeat(32), "amp-a"), entry(3, "light16", "c".repeat(32), "amp-a")];
    expect(
      planPermanentCapture({
        state,
        capture: { ...capture, version: "light14" },
        mode: "install",
        info,
        inventory: inventory(entries),
      }),
    ).toEqual({
      kind: "install",
      address: { storage: "store", number: 3 },
    });
    expect(
      planPermanentCapture({
        state,
        capture: { ...capture, ampId: "amp-b" },
        mode: "install",
        info,
        inventory: inventory([entry(1, "original", "b".repeat(32), "amp-a")]),
      }),
    ).toEqual({ kind: "install", address: { storage: "store", number: 2 } });
    expect(
      planPermanentCapture({
        state,
        capture: { ...capture, version: "full", ampId: "amp-a" },
        mode: "install",
        info,
        inventory: inventory([entry(1, "original", "b".repeat(32), "amp-a")]),
      }),
    ).toEqual({ kind: "install", address: { storage: "store", number: 2 } });
  });

  it("refuses replacing a base entry or wrong amplifier in a version region", () => {
    const state = storeState(true);
    const base = { ...entry(5, "original", "b".repeat(32)), place: 0, ampId: undefined };
    const version = entry(5, "original", "c".repeat(32), "amp-a");
    expect(
      planPermanentCapture({
        state,
        capture,
        mode: "replace",
        chosenAddress: { storage: "store", number: 5 },
        expectedIdentity: "b".repeat(32),
        info,
        inventory: inventory([base, version]),
      }).kind,
    ).toBe("refused");
    expect(
      planPermanentCapture({
        state,
        capture: { ...capture, ampId: "amp-b" },
        mode: "replace",
        chosenAddress: { storage: "store", number: 5 },
        expectedIdentity: "c".repeat(32),
        info,
        inventory: inventory([version]),
      }).kind,
    ).toBe("refused");
  });
});
