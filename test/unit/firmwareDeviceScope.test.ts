import { describe, expect, it } from "vitest";

import { FirmwareCapabilityService } from "../../src/renderer/workbench/services/FirmwareCapabilityService";
import { profileState } from "../fixtures/floor-firmware/FloorSimulator";

describe("firmware device scope", () => {
  it("keeps capture placement but withholds Levels on Helix LT", () => {
    const service = new FirmwareCapabilityService();
    const lt = profileState("helix-lt");
    expect(service.capturePlacement(lt)).toBe(true);
    expect(service.levels(lt)).toBe(false);
    expect(service.scopeNote(lt)).toContain("Levels is not available");
  });

  it("keeps the primary Floor scope and does not enable features without a current connection", () => {
    const service = new FirmwareCapabilityService();
    expect(service.levels(profileState("no-store"))).toBe(true);
    expect(service.capturePlacement({ status: "unavailable", reason: "No Floor." })).toBe(false);
  });
});
