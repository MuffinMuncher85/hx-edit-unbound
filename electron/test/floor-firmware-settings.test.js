// Simulated Main settings flow: verified row changes, read-only refusal, backup/restore filtering, reset recovery,
// malformed/newer files and Floor-driven naming.

const assert = require("node:assert/strict");
const test = require("node:test");
const { mkdtemp, readFile, rm, writeFile } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const path = require("node:path");

const { FloorSettingsWorker } = require("../build/main/services/floor/FloorSettingsWorker");
const { FloorSettingsFiles } = require("../build/main/services/floor/FloorSettingsFiles");
const { FloorSettingsRecoveryService } = require("../build/main/services/floor/FloorSettingsRecoveryService");
const { groupSettings } = require("../build/domain/backend/firmware/settingsReading");
const { floorModelNameChoice, modelNameChoice } = require("../build/domain/backend/catalog/namCatalog");

function row(identifier, overrides = {}) {
  return {
    identifier,
    group: "Preferences",
    page: "Page 1",
    order: 1,
    label: identifier,
    rawValue: 1,
    displayValue: "1",
    defaultValue: 1,
    changed: false,
    permission: "writable-number",
    range: { min: 0, max: 3 },
    ...overrides,
  };
}

function reading(rows) {
  return {
    connectionId: "connection-1",
    readAt: "2026-12-30T12:00:00.000Z",
    status: "current",
    groups: groupSettings(rows),
  };
}

function simulatorPort(rows) {
  const writes = [];
  const state = { reading: reading(rows) };
  return {
    writes,
    state,
    port: {
      read: async () => structuredClone(state.reading),
      write: async (identifier, value) => {
        writes.push([identifier, value]);
        const found = state.reading.groups
          .flatMap((group) => group.rows)
          .find((item) => item.identifier === identifier);
        if (!found) return "refused";
        found.rawValue = value;
        found.changed = value !== found.defaultValue;
        return "confirmed";
      },
    },
  };
}

test("settings changes confirm by read-back, refuse read-only/stale rows and send one write", async () => {
  const simulator = simulatorPort([row("ok", { range: { min: 0, max: 3 } }), row("ro", { permission: "read-only" })]);
  const worker = new FloorSettingsWorker(simulator.port);
  const ok = await worker.change({ action: "change", settingId: "ok", expectedValue: 1, value: 2 });
  assert.equal(ok.status, "confirmed");
  assert.equal(ok.outcome.row.rawValue, 2);
  const readOnly = await worker.change({ action: "change", settingId: "ro", expectedValue: 1, value: 2 });
  assert.equal(readOnly.status, "refused");
  const stale = await worker.change({ action: "change", settingId: "ok", expectedValue: 1, value: 3 });
  assert.equal(stale.status, "refused");
  assert.deepEqual(simulator.writes, [["ok", 2]]);
});

test("backups restore only current valid rows and leave malformed/newer files untouched", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "hx-settings-sim-"));
  try {
    const files = new FloorSettingsFiles();
    const backup = path.join(folder, "backup.json");
    await files.writeBackup(backup, { version: 1, values: { ok: 3, ro: 2, unknown: 1, bad: "no" } });
    const loaded = await files.readBackup(backup);
    assert.equal(loaded.ok, true);
    const plan = files.planRestore(
      loaded.backup,
      reading([row("ok"), row("ro", { permission: "read-only" }), row("bad")]),
    );
    assert.deepEqual(plan.toWrite, [{ identifier: "ok", value: 3 }]);
    assert.deepEqual(
      plan.skip.map((item) => item.reason),
      ["invalid", "unsupported", "not-a-number"],
    );
    const malformed = path.join(folder, "malformed.json");
    await writeFile(malformed, "{not json");
    assert.deepEqual(await files.readBackup(malformed), { ok: false, reason: "invalid" });
    assert.equal(await readFile(malformed, "utf8"), "{not json");
    const newer = path.join(folder, "newer.json");
    const newerText = JSON.stringify({ kind: "hx-unbound-floor-settings", format: 2, settings: {} });
    await writeFile(newer, newerText);
    assert.deepEqual(await files.readBackup(newer), { ok: false, reason: "newer" });
    assert.equal(await readFile(newer, "utf8"), newerText);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("post-install reset offers differences and writes only chosen rows after startup", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "hx-settings-sim-"));
  try {
    const files = new FloorSettingsFiles();
    const keptPath = path.join(folder, "floor-settings.json");
    await files.writeKept(keptPath, {
      format: 1,
      capturedAt: "2026-12-30",
      sourceFirmware: "sim",
      userOwned: [],
      values: { ok: 3 },
    });
    const reset = reading([row("ok", { rawValue: 0, defaultValue: 0, changed: false })]);
    const service = new FloorSettingsRecoveryService(files);
    assert.equal((await service.startup(keptPath, async () => reset)).status, "reset");
    assert.equal(service.pendingQuestion().toWrite.length, 1);
    const applied = [];
    const result = await service.restoreChosen(["ok"], async (identifier, value) => {
      applied.push([identifier, value]);
      return "confirmed";
    });
    assert.deepEqual(applied, [["ok", 3]]);
    assert.equal(result.stoppedAt, undefined);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("a valid Floor Model Names reading wins over a local Real names preference", () => {
  const named = reading([row("0xE8", { rawValue: 1, displayValue: "Real", choices: [0, 1] })]);
  assert.equal(floorModelNameChoice(named), "real");
  assert.equal(modelNameChoice({ realNames: false }, floorModelNameChoice(named)), "real");
  const local = reading([row("0xE8", { rawValue: 0, displayValue: "Default", choices: [0, 1] })]);
  assert.equal(modelNameChoice({ realNames: true }, floorModelNameChoice(local)), "helix");
  assert.equal(floorModelNameChoice({ ...named, status: "newer" }), null);
});
