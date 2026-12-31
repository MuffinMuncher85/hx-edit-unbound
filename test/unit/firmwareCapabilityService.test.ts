import { describe, expect, it } from "vitest";

import { FirmwareCapabilityService } from "../../src/renderer/workbench/services/FirmwareCapabilityService";
import { profileState } from "../fixtures/floor-firmware/FloorSimulator";

describe("renderer firmware capability service", () => {
  it("requests one fresh capability reading through the typed firmware ask bridge", () => {
    const calls: unknown[] = [];
    const service = new FirmwareCapabilityService({ ask: (_name, value) => calls.push(value) });
    service.request();
    expect(calls[0]).toMatchObject({ method: "capabilities" });
    expect((calls[0] as { id: number }).id).toBeGreaterThan(0);
  });

  it("keeps the scope wording for LT and the existing Levels boundary", () => {
    const service = new FirmwareCapabilityService();
    expect(service.capturePlacement(profileState("helix-lt"))).toBe(true);
    expect(service.levels(profileState("helix-lt"))).toBe(false);
    expect(service.scopeNote(profileState("helix-lt"))).toContain("Levels");
  });
});
