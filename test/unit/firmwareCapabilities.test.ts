import { describe, expect, it } from "vitest";

import {
  capabilitiesFromFloorIdentity,
  historicalCapabilities,
  parseFirmwareCapabilities,
} from "../../src/domain/backend/firmware/capabilities";
import { profileCapabilities } from "../fixtures/floor-firmware/FloorSimulator";

describe("firmware capabilities", () => {
  it("keeps a complete identify answer and all of its declared kinds", () => {
    const state = parseFirmwareCapabilities(profileCapabilities("all-kinds-store"));
    expect(state.status).toBe("current");
    if (state.status !== "current") return;
    expect(state.capabilities.captureStore.mode).toBe("all-kinds");
    expect(state.capabilities.captureStore.kinds).toContain("light14");
    expect(state.capabilities.namBlocks.map((block) => block.symbol)).toContain("HD2_AmpNAMA2Full");
  });

  it("does not turn a missing answer or malformed store into permissive support", () => {
    expect(parseFirmwareCapabilities(null).status).toBe("unavailable");
    const valid = { ...profileCapabilities("no-store"), captureStore: { mode: "all-kinds", kinds: [] } };
    expect(parseFirmwareCapabilities(valid).status).toBe("malformed");
  });

  it("rejects duplicate blocks and invalid loads while accepting a known older settings shape", () => {
    const duplicate = {
      ...profileCapabilities("settings-valid"),
      namBlocks: [
        { symbol: "HD2_AmpNAMLite", name: "NAM A2 Lite" },
        { symbol: "HD2_AmpNAMLite", name: "NAM A2 Lite" },
      ],
    };
    expect(parseFirmwareCapabilities(duplicate).status).toBe("malformed");
    const old = { ...profileCapabilities("settings-valid"), settingsTable: { state: "old-known" } };
    expect(parseFirmwareCapabilities(old).status).toBe("current");
  });

  it("marks the previous connection historical instead of treating it as current", () => {
    const state = parseFirmwareCapabilities(profileCapabilities("no-store"));
    const old = historicalCapabilities(state, "2026-12-30T12:05:00.000Z");
    expect(old.status).toBe("historical");
    if (old.status === "historical") expect(old.replacedAt).toContain("12:05");
  });

  it("reads the real identify block ids and a Lite-capable store table", () => {
    const state = capabilitiesFromFloorIdentity(
      {
        fmt: 1,
        blocks: [
          [380, 3600],
          [383, 100],
          [516, 2800],
          [768, 750],
        ],
        store: { fmt: 2, kinds: [2, 3] },
      },
      { connectionId: "c1", floorModel: "helix-floor", capturedAt: "2026-12-30T12:00:00.000Z" },
    );
    expect(state.status).toBe("current");
    if (state.status !== "current") return;
    expect(state.capabilities.captureStore.kinds).toEqual(["original", "light16", "light14", "pedal"]);
    expect(state.capabilities.namBlocks.map((block) => block.symbol)).toContain("HD2_AmpNAMA2Full");
  });

  it("refuses an unknown store format and an identify answer without the base NAM block", () => {
    const context = { connectionId: "c1", floorModel: "helix-floor" as const, capturedAt: "2026-12-30T12:00:00.000Z" };
    expect(capabilitiesFromFloorIdentity({ fmt: 1, blocks: [[380, 3600]], store: { fmt: 99 } }, context).status).toBe(
      "malformed",
    );
    expect(capabilitiesFromFloorIdentity({ fmt: 1, blocks: [[768, 750]] }, context).status).toBe("malformed");
  });

  it("keeps the version region only when the Lite-capable store and format agree", () => {
    const context = { connectionId: "c1", floorModel: "helix-floor" as const, capturedAt: "2026-12-30T12:00:00.000Z" };
    const store = { fmt: 2, kinds: [1, 2, 3], versions: 1 };
    const current = capabilitiesFromFloorIdentity({ fmt: 1, blocks: [[380, 3250]], store }, context);
    expect(current.status).toBe("current");
    if (current.status === "current") expect(current.capabilities.captureStore.versionRegion).toBe(true);
    expect(
      capabilitiesFromFloorIdentity(
        { fmt: 1, blocks: [[380, 3250]], store: { fmt: 2, kinds: [1], versions: 1 } },
        context,
      ),
    ).toMatchObject({ status: "current", capabilities: { captureStore: { mode: "full-only" } } });
  });
});
