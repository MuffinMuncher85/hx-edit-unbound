// Simulated Helix LT scope plus the selection actions that cross the renderer/main boundary.

const assert = require("node:assert/strict");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const test = require("node:test");

const {
  deviceScopeNote,
  supportsCapturePlacement,
  supportsLevels,
} = require("../build/domain/backend/firmware/deviceScope");
const { requiredCaptureStorage } = require("../build/domain/backend/firmware/capturePlacement");
const { LiveLibraryService } = require("../build/main/services/LiveLibraryService");
const { loadManyAction } = require("../build/main/services/LiveSlotCaptureActions");

function ltState() {
  return {
    status: "current",
    capabilities: {
      connectionId: "sim-lt",
      floorModel: "helix-lt",
      capturedAt: "2026-12-30T12:00:00.000Z",
      captureStore: { mode: "none", kinds: [] },
      namBlocks: [{ symbol: "HD2_AmpNAMLite", name: "NAM A2 Lite", load: 36 }],
      settingsTable: { state: "absent" },
      metronome: false,
    },
  };
}

test("a supported LT keeps capture placement and slot rules but Levels remains unavailable", () => {
  const state = ltState();
  assert.equal(supportsCapturePlacement(state), true);
  assert.equal(supportsLevels(state), false);
  assert.match(deviceScopeNote(state), /Levels is not available/);
  assert.equal(requiredCaptureStorage(state, "original").kind, "ir-slot");
  assert.equal(requiredCaptureStorage(state, "full").kind, "blocked");
});

test("a selected local-capture removal reports each item and leaves the Floor alone", async () => {
  const root = mkdtempSync(join(tmpdir(), "hx-lt-selection-"));
  try {
    const service = new LiveLibraryService({ folder: join(root, "NAM Library") });
    const capture = (name) =>
      new TextEncoder().encode(
        JSON.stringify({ architecture: "WaveNet", weights: [0.1, 0.2], metadata: { gear_type: "amp", name } }),
      );
    const first = await service.importNam(capture("First"), "First.nam");
    const second = await service.importNam(capture("Second"), "Second.nam");
    const ids = [first, second].map((messages) => {
      const found = messages.find((message) => message.type === "library");
      return found.library.rows.at(-1).id;
    });
    const answer = await service.handle("library", { do: "removeMany", ids: [ids[0], "f".repeat(64), ids[1]] });
    const text = answer
      .filter((message) => message.type === "notice")
      .map((message) => message.text)
      .join(" ");
    assert.match(text, /Removed .*First/);
    assert.match(text, /no longer in the library/);
    assert.match(text, /Removed .*Second/);
    assert.deepEqual(service.view().rows, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("placing selected captures keeps partial success visible when another item fails", async () => {
  const notices = [];
  let nextSlot = 1;
  const slots = {
    host: { syncEpoch: "live" },
    entry: (id) =>
      ({ a: { name: "Alpha", irSlots: [] }, b: { name: "Broken", irSlots: [] }, c: { name: "Gamma", irSlots: [] } })[
        id
      ] || null,
    payloads: {
      payloadFor: async (id) => {
        if (id === "b") throw new Error("conversion unavailable");
        return { name: id, samples: [], contentId: id };
      },
    },
    permanentCapture: async (request) => ({
      operationId: 1,
      requestId: request.requestId,
      capture: request.capture,
      state: "confirmed",
      address: { storage: "ir-slot", number: nextSlot++ },
    }),
    notice: (text) => {
      notices.push(text);
      return [{ type: "notice", text }];
    },
    sessionStatus: () => [{ type: "session", kind: "status" }],
    stateMessage: () => [],
    libraryMessages: () => [],
    sync: () => true,
    applyState: () => undefined,
  };
  await loadManyAction(slots, ["a", "b", "c"]);
  assert.match(notices.join(" "), /Placed .*Alpha.*User IR slot 1/);
  assert.match(notices.join(" "), /Could not place .*Broken.*conversion unavailable/);
  assert.match(notices.join(" "), /Placed .*Gamma.*User IR slot 2/);
});
