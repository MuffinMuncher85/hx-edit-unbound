import { describe, expect, it } from "vitest";

import { availableNamBlocks, namPlacementBlocker } from "../../src/domain/backend/firmware/namBlocks";
import { supportedNamModels } from "../../src/domain/backend/catalog/namCatalog";
import { profileState } from "../fixtures/floor-firmware/FloorSimulator";

const freePath = {
  path: 1 as const,
  path2Empty: true,
  otherFullOnPath1: false,
  liteBesideFullOnPath1: 0,
  pedalBesideFullOnPath1: false,
};

describe("firmware NAM blocks", () => {
  it("offers only blocks reported by the current firmware", () => {
    expect(availableNamBlocks(profileState("all-kinds-store"))).toContain("HD2_AmpNAMA2Full");
    expect(availableNamBlocks(profileState("no-store"))).not.toContain("HD2_AmpNAMA2Full");
    expect(availableNamBlocks({ status: "unavailable", reason: "no answer" })).toEqual([]);
    expect(supportedNamModels(profileState("all-kinds-store")).map((model) => model.symbol)).toContain(
      "HD2_AmpNAMA2Full",
    );
    expect(supportedNamModels(profileState("no-store")).map((model) => model.symbol)).not.toContain("HD2_AmpNAMA2Full");
  });

  it("refuses Full away from path 1, with non-empty path 2 or beside another Full", () => {
    expect(namPlacementBlocker(profileState("all-kinds-store"), "HD2_AmpNAMA2Full", freePath)).toBeNull();
    expect(
      namPlacementBlocker(profileState("all-kinds-store"), "HD2_AmpNAMA2Full", { ...freePath, path: 2 }),
    ).toContain("path 1");
    expect(
      namPlacementBlocker(profileState("all-kinds-store"), "HD2_AmpNAMA2Full", { ...freePath, path2Empty: false }),
    ).toContain("path 2");
    expect(
      namPlacementBlocker(profileState("all-kinds-store"), "HD2_AmpNAMA2Full", { ...freePath, otherFullOnPath1: true }),
    ).toContain("Only one");
  });

  it("allows one Lite block beside a Full but refuses the pedal, the engine and another Lite", () => {
    const beside = { ...freePath, otherFullOnPath1: true };
    expect(namPlacementBlocker(profileState("all-kinds-store"), "HD2_AmpNAMLite16", beside)).toBeNull();
    expect(namPlacementBlocker(profileState("all-kinds-store"), "HD2_AmpNAMPedal", beside)).toContain("does not go");
    expect(
      namPlacementBlocker(profileState("all-kinds-store"), "HD2_AmpNAMLite14", { ...beside, liteBesideFullOnPath1: 1 }),
    ).toContain("Only one");
    expect(namPlacementBlocker(profileState("all-kinds-store"), "HD2_AmpNAMEngine", beside)).toContain("belongs");
  });
});
