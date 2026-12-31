import { describe, expect, it } from "vitest";

import { liveNamPlacementBlocker } from "../../src/domain/backend/live/liveNamBlocks";
import type { SessionBlock } from "../../src/domain/backend/session/types";

const models = new Set([
  "HD2_AmpNAMLite",
  "HD2_AmpNAMLite16",
  "HD2_AmpNAMPedal",
  "HD2_AmpNAMA2Full",
  "HD2_AmpNAMEngine",
]);

function block(id: string, model: string, dsp = 0): SessionBlock {
  return { id, model, dsp, path: 0, position: 0, enabled: true };
}

describe("live NAM placement adapter", () => {
  it("blocks Full on path 2 or when path 2 has another block", () => {
    expect(liveNamPlacementBlocker([], models, "HD2_AmpNAMA2Full", 1)).toContain("path 1");
    expect(liveNamPlacementBlocker([block("block10", "HD2_AmpNAMLite", 1)], models, "HD2_AmpNAMA2Full", 0)).toContain(
      "path 2",
    );
    expect(liveNamPlacementBlocker([], models, "HD2_AmpNAMA2Full", 0)).toBeNull();
  });

  it("allows one Lite beside Full but not the pedal or a second Lite", () => {
    const full = block("f", "HD2_AmpNAMA2Full");
    expect(liveNamPlacementBlocker([full], models, "HD2_AmpNAMLite16", 0)).toBeNull();
    expect(liveNamPlacementBlocker([full], models, "HD2_AmpNAMPedal", 0)).toContain("does not go");
    expect(liveNamPlacementBlocker([full, block("l", "HD2_AmpNAMLite")], models, "HD2_AmpNAMLite16", 0)).toContain(
      "Only one",
    );
  });

  it("excludes the block being replaced or moved from the placement count", () => {
    const full = block("f", "HD2_AmpNAMA2Full");
    expect(liveNamPlacementBlocker([full], models, "HD2_AmpNAMA2Full", 0, "f")).toBeNull();
    expect(liveNamPlacementBlocker([full], models, "HD2_AmpNAMPedal", 0, "f")).toBeNull();
  });
});
