// Simulated NAM block add/replace/move checks over the live placement adapter with realistic path endpoints.

const assert = require("node:assert/strict");
const test = require("node:test");

const { liveNamPlacementBlocker } = require("../build/domain/backend/live/liveNamBlocks");
const { FirmwareBlockService } = require("../build/main/services/floor/FirmwareBlockService");

const MODELS = new Set([
  "HD2_AmpNAMLite",
  "HD2_AmpNAMPedal",
  "HD2_AmpNAMLite16",
  "HD2_AmpNAMLite14",
  "HD2_AmpNAMA2Full",
  "HD2_AmpNAMEngine",
]);

function endpoints(dsp) {
  return [
    { id: "inputA", model: "HD2_AppDSPFlow1Input", dsp },
    { id: "inputB", model: "HD2_AppDSPFlow1Input", dsp },
    { id: "split", model: "HD2_AppDSPFlowSplitY", dsp },
    { id: "join", model: "HD2_AppDSPFlowJoin", dsp },
    { id: "outputA", model: "HD2_AppDSPFlowOutput", dsp },
    { id: "outputB", model: "HD2_AppDSPFlowOutput", dsp },
  ];
}

function namBlock(id, model, dsp = 0) {
  return { id, model, dsp, path: id.startsWith("block1") ? 1 : 0, position: 0, enabled: true };
}

test("a Full can be added or replace a block when path 2 has only its endpoints", () => {
  const blocks = [...endpoints(0), ...endpoints(1), namBlock("block0", "HD2_AmpNAMLite")];
  assert.equal(liveNamPlacementBlocker(blocks, MODELS, "HD2_AmpNAMA2Full", 0), null);
  assert.equal(liveNamPlacementBlocker(blocks, MODELS, "HD2_AmpNAMA2Full", 0, "block0"), null);
});

test("a real block on path 2 still blocks a Full", () => {
  const blocks = [...endpoints(0), ...endpoints(1), namBlock("block10", "HD2_AmpNAMA2Full", 1)];
  assert.match(liveNamPlacementBlocker(blocks, MODELS, "HD2_AmpNAMA2Full", 0), /path 2/);
});

test("replacing/moving within a Full path keeps the one Lite block rule", () => {
  const full = namBlock("block0", "HD2_AmpNAMA2Full");
  const blocks = [...endpoints(0), ...endpoints(1), full, namBlock("block1", "HD2_AmpNAMLite16")];
  assert.equal(liveNamPlacementBlocker(blocks, MODELS, "HD2_AmpNAMLite14", 0, "block1"), null);
  assert.match(liveNamPlacementBlocker(blocks, MODELS, "HD2_AmpNAMPedal", 0, "block1"), /does not go beside/);
  assert.match(liveNamPlacementBlocker(blocks, MODELS, "HD2_AmpNAMEngine", 0, "block1"), /belongs/);
});

test("all reported NAM block types resolve with their firmware cost and storage", () => {
  const state = {
    status: "current",
    capabilities: {
      connectionId: "nam-block-test",
      floorModel: "helix-floor",
      capturedAt: "2026-12-30T12:00:00.000Z",
      captureStore: { mode: "all-kinds", kinds: ["full", "original", "light16", "light14", "pedal"] },
      namBlocks: [
        { symbol: "HD2_AmpNAMLite", name: "NAM A2 Lite", load: 36 },
        { symbol: "HD2_AmpNAMPedal", name: "NAM Pedal", load: 7.5 },
        { symbol: "HD2_AmpNAMLite16", name: "NAM Lite 16", load: 28 },
        { symbol: "HD2_AmpNAMLite14", name: "NAM Lite 14", load: 25.75 },
        { symbol: "HD2_AmpNAMA2Full", name: "NAM A2 Full", load: 1 },
        { symbol: "HD2_AmpNAMEngine", name: "NAM Engine", load: 0 },
      ],
      settingsTable: { state: "valid", format: 1 },
      metronome: true,
    },
  };
  const service = new FirmwareBlockService(() => state);
  assert.deepEqual(
    ["original", "pedal", "light16", "light14", "full"].map((kind) => {
      const found = service.application(kind);
      return found.ok ? [kind, found.symbol, found.load, found.placement] : [kind, "refused"];
    }),
    [
      ["original", "HD2_AmpNAMLite", 36, "store"],
      ["pedal", "HD2_AmpNAMPedal", 7.5, "store"],
      ["light16", "HD2_AmpNAMLite16", 28, "store"],
      ["light14", "HD2_AmpNAMLite14", 25.75, "store"],
      ["full", "HD2_AmpNAMA2Full", 1, "store"],
    ],
  );
});
