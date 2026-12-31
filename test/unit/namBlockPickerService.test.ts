import { describe, expect, it } from "vitest";

import { namBlockPickBlocker, namBlockPickerRows } from "../../src/renderer/workbench/services/NamBlockPickerService";
import { profileState } from "../fixtures/floor-firmware/FloorSimulator";
import { LibraryService } from "../../src/renderer/workbench/services/LibraryService";
import { firmwareOperationView } from "../../src/renderer/workbench/services/FirmwareOperationService";
import type { LibraryKind } from "../../src/renderer/workbench/services/LibraryTypes";

describe("capability-driven NAM block picker rows", () => {
  it("lists each reported block with its firmware cost", () => {
    const rows = namBlockPickerRows(profileState("all-kinds-store"));
    expect(rows.find((row) => row.symbol === "HD2_AmpNAMA2Full")).toMatchObject({ load: 1, name: "NAM A2 Full" });
    expect(rows.map((row) => row.symbol)).toContain("HD2_AmpNAMLite16");
    expect(rows.map((row) => row.symbol)).toContain("HD2_AmpNAMPedal");
  });

  it("explains a block this firmware does not report and never blocks other models", () => {
    const state = profileState("no-store");
    expect(namBlockPickBlocker(state, "HD2_AmpNAMA2Full")).toContain("does not report");
    expect(namBlockPickBlocker(state, "HD2_AmpNAMLite")).toBeNull();
    expect(namBlockPickBlocker(state, "HD2_DelayTransistorTape")).toBeNull();
    expect(namBlockPickerRows({ status: "unavailable", reason: "none" })).toEqual([]);
  });

  it("removes a drag destination when the connection does not report that block", () => {
    firmwareOperationView.receive({ type: "firmwareCapabilities", state: profileState("no-store") });
    const service = new LibraryService({
      blockFacts: { captureUrls: () => [] },
      chainService: { fitsOn: () => true },
    } as never);
    const kind = {
      drag: "nam",
      tint: [1, 2, 3],
      model: () => "HD2_AmpNAMA2Full",
      fits: () => false,
      swap: () => undefined,
      add: () => undefined,
    } satisfies LibraryKind;
    expect(service.dragInfo("captures", kind, { slot: 1 } as never).allowed).toEqual([]);
  });
});
