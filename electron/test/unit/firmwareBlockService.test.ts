import { describe, expect, it } from "vitest";

import {
  captureBlockSymbol,
  captureKindForVersionKey,
  FirmwareBlockService,
} from "../../src/main/services/floor/FirmwareBlockService";
import type { CaptureKind, FirmwareCapabilityState } from "../../src/shared/types/floorFirmware";
import { profileState } from "../fixtures/floor-firmware/FloorSimulator";

const KINDS: readonly CaptureKind[] = ["original", "light16", "light14", "pedal", "full"];

function serviceFor(profile: Parameters<typeof profileState>[0]): FirmwareBlockService {
  const state = profileState(profile);
  return new FirmwareBlockService(() => state);
}

describe("firmware block application", () => {
  it("maps every capture kind to the matching NAM block and library version key", () => {
    expect(KINDS.map(captureBlockSymbol)).toEqual([
      "HD2_AmpNAMLite",
      "HD2_AmpNAMLite16",
      "HD2_AmpNAMLite14",
      "HD2_AmpNAMPedal",
      "HD2_AmpNAMA2Full",
    ]);
    expect(captureKindForVersionKey("original")).toBe("original");
    expect(captureKindForVersionKey("pedal")).toBe("pedal");
    expect(captureKindForVersionKey("light16")).toBe("light16");
    expect(captureKindForVersionKey("light14")).toBe("light14");
    expect(captureKindForVersionKey("full")).toBe("full");
    expect(captureKindForVersionKey("missing")).toBeNull();
  });

  it("resolves block support and the store destination from one current capability answer", () => {
    const service = serviceFor("all-kinds-store");
    for (const kind of KINDS) {
      expect(service.application(kind)).toMatchObject({
        ok: true,
        symbol: captureBlockSymbol(kind),
        placement: "store",
      });
    }
    expect(service.application("original")).toMatchObject({ blockName: "NAM A2 Lite", load: 36 });
  });

  it("identifies the version to use with its symbol", () => {
    const service = serviceFor("all-kinds-store");
    for (const kind of KINDS) {
      const application = service.application(kind);
      expect(application.ok ? captureBlockSymbol(kind) : null).toBe(application.ok ? application.symbol : undefined);
    }
  });

  it("keeps no-store placement on User IR slots and refuses a version with no supported block", () => {
    expect(serviceFor("no-store").application("original")).toMatchObject({ ok: true, placement: "ir-slot" });
    expect(serviceFor("no-store").application("full")).toMatchObject({
      ok: false,
      reason: expect.stringContaining("does not report"),
    });
    expect(serviceFor("full-only-store").application("full")).toMatchObject({ ok: true, placement: "store" });
    expect(serviceFor("full-only-store").application("original")).toMatchObject({
      ok: true,
      placement: "ir-slot",
    });
    expect(serviceFor("unsupported-store").application("light16")).toMatchObject({ ok: false });
  });

  it("refuses stale or unavailable capability records instead of applying a remembered block", () => {
    const current = profileState("all-kinds-store");
    if (current.status !== "current") throw new Error("The fixture must be current.");
    const historical: FirmwareCapabilityState = {
      status: "historical",
      capabilities: current.capabilities,
      replacedAt: "2026-12-30T13:00:00.000Z",
    };
    expect(new FirmwareBlockService(() => historical).application("original")).toEqual({
      ok: false,
      reason: "The Floor must be identified again.",
    });
    expect(
      new FirmwareBlockService(() => ({ status: "unavailable", reason: "No Floor." })).application("original"),
    ).toEqual({ ok: false, reason: "No Floor." });
  });
});
