// Simulated Main metronome reads/writes across preset switches and the two preset save routes.

const assert = require("node:assert/strict");
const test = require("node:test");

const { FloorMetronomeWorker } = require("../build/main/services/floor/FloorMetronomeWorker");
const { FloorMetronomeService } = require("../build/main/services/floor/FloorMetronomeService");
const { saveAction } = require("../build/domain/backend/live/livePresetActions");
const { LiveLevelsSession } = require("../build/main/services/LiveLevelsSession");

const EXPECTED = { presetId: "0:1", loadContext: "load-1" };

function fakePort(options = {}) {
  let context = { presetId: "0:1", loadContext: "load-1" };
  let beats = 4;
  let accent = true;
  const writes = [];
  return {
    writes,
    switchTo: (next) => {
      context = next;
    },
    context: () => context,
    read: async () => {
      if (options.unsupported) return "unsupported";
      if (options.read) return options.read();
      return { source: options.global ? "global" : "preset", beats, accent };
    },
    write: async (at, nextBeats, nextAccent) => {
      writes.push([at.presetId, at.loadContext, nextBeats, nextAccent]);
      if (options.write) return options.write();
      beats = nextBeats;
      accent = nextAccent;
      return "confirmed";
    },
  };
}

test("a delayed read is discarded after rapid preset switching and suggests no write", async () => {
  let release = () => undefined;
  const delayed = new Promise((resolve) => {
    release = resolve;
  });
  const port = fakePort({ read: () => delayed });
  const pending = new FloorMetronomeWorker(port).read({ action: "read", ...EXPECTED });
  port.switchTo({ presetId: "0:2", loadContext: "load-2" });
  release({ source: "preset", beats: 9, accent: true });
  const result = await pending;
  assert.equal(result.result, "cancelled");
  assert.equal(result.state, undefined);
  const write = await new FloorMetronomeWorker(port).change(
    { action: "change", ...EXPECTED, beats: 8, accent: true },
    null,
  );
  assert.equal(write.result, "cancelled");
  assert.equal(port.writes.length, 0);
});

test("Per Preset off refuses hidden writes; turning it on permits a read-back-confirmed change", async () => {
  const off = fakePort({ global: true });
  const refused = await new FloorMetronomeWorker(off).change(
    { action: "change", ...EXPECTED, beats: 6, accent: false },
    null,
  );
  assert.equal(refused.result, "refused");
  assert.match(refused.reason, /Per Preset/);
  assert.equal(off.writes.length, 0);
  const on = fakePort();
  const service = new FloorMetronomeService(on);
  const changed = await service.change({ action: "change", ...EXPECTED, beats: 6, accent: false });
  assert.equal(changed.result, "confirmed");
  assert.equal(changed.state.status, "unsaved");
  assert.equal(service.currentState("0:1", "load-1").status, "unsaved");
  assert.equal(on.writes.length, 1);
});

test("missing support hides the tile and never attempts a change", async () => {
  const port = fakePort({ unsupported: true });
  const worker = new FloorMetronomeWorker(port);
  const read = await worker.read({ action: "read", ...EXPECTED });
  assert.equal(read.state.source, "unsupported");
  assert.equal(read.state.status, "unavailable");
  const change = await worker.change({ action: "change", ...EXPECTED, beats: 6, accent: false }, read.state);
  assert.equal(change.result, "refused");
  assert.equal(port.writes.length, 0);
});

function saveHost() {
  const host = {
    currentPreset: { setlist: 0, preset: 0, name: "Test Preset", modified: true },
    metronomeDirty: true,
    state: { preset: { setlist: 0, number: 0, name: "Test Preset" } },
    saves: [],
    editor: {
      savePreset: (...args) => host.saves.push(args),
    },
    messages: () => [{ type: "state" }],
    notice: (text) => [{ type: "notice", text }],
  };
  return host;
}

test("both the preset save action and the Levels save route clear confirmed metronome dirtiness", () => {
  const first = saveHost();
  const posted = saveAction(first, { confirm: true });
  assert.equal(posted[0].type, "state");
  assert.equal(first.saves.length, 1);
  assert.equal(first.metronomeDirty, false);
  assert.equal(first.currentPreset.modified, false);
  const second = saveHost();
  assert.equal(new LiveLevelsSession(second).save(), null);
  assert.equal(second.saves.length, 1);
  assert.equal(second.metronomeDirty, false);
  assert.equal(second.currentPreset.modified, false);
});
