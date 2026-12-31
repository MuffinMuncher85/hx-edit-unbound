import { describe, expect, it } from "vitest";

import { CaptureStoreService } from "../../src/renderer/workbench/services/CaptureStoreService";
import { FirmwareCapabilityService } from "../../src/renderer/workbench/services/FirmwareCapabilityService";
import { FirmwareOperationView } from "../../src/renderer/workbench/services/FirmwareOperationService";
import { FloorSettingsService, FloorSettingsView } from "../../src/renderer/workbench/services/FloorSettingsService";
import { MetronomeService, MetronomeView } from "../../src/renderer/workbench/services/MetronomeService";
import { profileState } from "../fixtures/floor-firmware/FloorSimulator";

describe("renderer firmware request ids", () => {
  it("shares one sequence across capture, capability, settings and metronome requests", () => {
    const ids: number[] = [];
    const bridge = { ask: (_name: string, value?: unknown) => ids.push((value as { id: number }).id) };
    new CaptureStoreService(bridge, new FirmwareOperationView()).list(profileState("all-kinds-store"));
    new FirmwareCapabilityService(bridge).request();
    new FloorSettingsService(bridge, new FloorSettingsView()).load();
    new MetronomeService(bridge, new MetronomeView()).load({ presetId: "0:1", loadContext: "load-1" });
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
  });
});
