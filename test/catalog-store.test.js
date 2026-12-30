"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { CatalogStore } = require("../build/main/services/catalog/CatalogStore");
const { CatalogImporter } = require("../build/main/services/catalog/CatalogImporter");
const fx = require("./fixtures/catalogFixtures.cjs");

let sequence = 0;

function setup(options = {}) {
  const root = fx.tempRoot();
  const fixture = fx.syntheticCatalog(path.join(root, "fixture-0"), options);
  const store = new CatalogStore({ root: path.join(root, "catalog"), rendererRoot: fixture.renderer });
  const importer = new CatalogImporter({
    store,
    rendererRoot: fixture.renderer,
    now: () => new Date("2026-12-30T00:00:00.000Z"),
    randomId: () => String((sequence += 1)),
  });
  return { root, fixture, store, importer };
}

function nextFixture(root, index, options = {}) {
  return fx.syntheticCatalog(path.join(root, `fixture-${index}`), options);
}

test("generation selection is atomic, keeps the old generation and retains the latest active snapshot", async () => {
  const { fixture, store, importer } = setup();
  const first = await importer.importCatalog({ sourceDirectory: fixture.source });
  const firstState = JSON.parse(fs.readFileSync(store.statePath, "utf8"));
  assert.deepEqual(Object.keys(firstState).sort(), ["activeGeneration", "schemaVersion"]);
  assert.equal(firstState.activeGeneration, first.generationId);
  assert.equal(firstState.schemaVersion, 1);

  const second = await importer.importCatalog({ sourceDirectory: fixture.source });
  const state = JSON.parse(fs.readFileSync(store.statePath, "utf8"));
  assert.equal(state.activeGeneration, second.generationId);
  assert.notEqual(second.generationId, first.generationId);
  const oldFile = path.join(store.generationsDir, first.generationId, "files", "Helix.sym");
  assert.equal(fs.existsSync(oldFile), true, "the previous generation is retained");

  const active = await store.active();
  assert.equal(active.status, "valid");
  assert.equal(active.loaded.snapshot.generationId, second.generationId);
});

test("missing, corrupt and dangling active state are recoverable invalid states, never a legacy fallback", async () => {
  const { store } = setup();
  assert.deepEqual(await store.active(), { status: "none" });

  fs.mkdirSync(store.root, { recursive: true });
  fs.writeFileSync(store.statePath, "{not json");
  const corrupt = await store.active();
  assert.equal(corrupt.status, "invalid");
  assert.match(corrupt.reason, /not valid JSON/i);

  fs.writeFileSync(store.statePath, JSON.stringify({ schemaVersion: 1, activeGeneration: "gen-missing" }));
  const dangling = await store.active();
  assert.equal(dangling.status, "invalid");
  assert.match(dangling.reason, /integrity|missing|manifest/i);

  fs.writeFileSync(store.statePath, JSON.stringify({ schemaVersion: 42, activeGeneration: "gen-missing" }));
  const unsupported = await store.active();
  assert.equal(unsupported.status, "invalid");
  assert.match(unsupported.reason, /schema/i);
});

test("a pending restart generation is recorded after activation and cleared by the next startup", async () => {
  const { fixture, store, importer } = setup();
  const first = await importer.importCatalog({ sourceDirectory: fixture.source });
  const second = await importer.importCatalog({
    sourceDirectory: fixture.source,
    sessionGenerationId: first.generationId,
  });
  assert.equal(second.pendingRestart, true);
  let state = JSON.parse(fs.readFileSync(store.statePath, "utf8"));
  assert.equal(state.pendingRestartGeneration, second.generationId);
  assert.equal(state.activeGeneration, second.generationId);

  const beforeRestart = await store.active();
  assert.equal(beforeRestart.status, "valid");
  assert.equal(beforeRestart.loaded.pendingRestart, true);

  const startup = await store.beginStartup();
  assert.equal(startup.status, "valid");
  assert.equal(startup.loaded.pendingRestart, false);
  state = JSON.parse(fs.readFileSync(store.statePath, "utf8"));
  assert.equal(state.pendingRestartGeneration, undefined);

  const after = await store.active();
  assert.equal(after.status, "valid");
  assert.equal(after.loaded.pendingRestart, false);
});

test("abandoned staging folders are ignored and removed while generations stay", async () => {
  const { fixture, store, importer } = setup();
  const first = await importer.importCatalog({ sourceDirectory: fixture.source });
  const staging = path.join(store.root, ".staging-abandoned");
  fs.mkdirSync(path.join(staging, "files"), { recursive: true });
  fs.writeFileSync(path.join(staging, "files", "Helix.sym"), "partial");
  await store.cleanupAbandonedStaging();
  assert.equal(fs.existsSync(staging), false);
  const active = await store.active();
  assert.equal(active.status, "valid");
  assert.equal(active.loaded.snapshot.generationId, first.generationId);
});

test("a symlinked source member is rejected without activation", async () => {
  const { fixture, store, importer, root } = setup();
  const target = path.join(root, "outside-helix.sym");
  fs.writeFileSync(target, JSON.stringify([{ symbol: "HD2_AmpTest" }]));
  fs.rmSync(path.join(fixture.source, "Helix.sym"));
  fs.symlinkSync(target, path.join(fixture.source, "Helix.sym"));

  const result = await importer.importCatalog({ sourceDirectory: fixture.source });
  assert.equal(result.state, "rejected");
  assert.match(result.message, /symbolic link/i);
  assert.deepEqual(await store.active(), { status: "none" });
  assert.deepEqual(await store.listGenerations(), []);
});

test("a symlinked directory entry (junction-shaped) is rejected as unsafe", async () => {
  const { fixture, store, importer, root } = setup();
  fs.rmSync(path.join(fixture.source, "amp.models"));
  fs.symlinkSync(root, path.join(fixture.source, "amp.models"), "dir");
  const result = await importer.importCatalog({ sourceDirectory: fixture.source });
  assert.equal(result.state, "rejected");
  assert.match(result.message, /symbolic link/i);
  assert.deepEqual(await store.active(), { status: "none" });
});

test("an unreadable source member is reported and nothing is activated", async (t) => {
  if (process.platform === "win32" || (typeof process.getuid === "function" && process.getuid() === 0)) {
    t.skip("this chmod-based permission check cannot run on Windows or as root");
    return;
  }
  const { fixture, store, importer } = setup();
  const target = path.join(fixture.source, "amp.models");
  fs.chmodSync(target, 0o000);
  let result;
  try {
    result = await importer.importCatalog({ sourceDirectory: fixture.source });
  } finally {
    fs.chmodSync(target, 0o600);
  }
  assert.equal(result.state, "rejected");
  assert.match(result.message, /could not be read/i);
  assert.deepEqual(await store.active(), { status: "none" });
});

test("a destination permission failure leaves the previous catalog active", async (t) => {
  if (process.platform === "win32" || (typeof process.getuid === "function" && process.getuid() === 0)) {
    t.skip("this chmod-based permission check cannot run on Windows or as root");
    return;
  }
  const { root, fixture, store, importer } = setup();
  const first = await importer.importCatalog({ sourceDirectory: fixture.source });
  assert.equal(first.state, "activated");
  const next = nextFixture(root, 1);
  fs.chmodSync(store.root, 0o500);
  let result;
  try {
    result = await importer.importCatalog({ sourceDirectory: next.source });
  } finally {
    fs.chmodSync(store.root, 0o700);
  }
  assert.equal(result.state, "failed");
  assert.match(result.message, /previous catalog/i);
  const active = await store.active();
  assert.equal(active.status, "valid");
  assert.equal(active.loaded.snapshot.generationId, first.generationId);
});

test("a running session keeps its prior generation untouched when a new one activates", async () => {
  const { fixture, store, importer } = setup();
  const first = await importer.importCatalog({ sourceDirectory: fixture.source });
  const held = await store.loadGeneration(first.generationId);
  const before = {};
  for (const member of held.snapshot.members) {
    before[member.name] = fs.readFileSync(path.join(held.filesRoot, member.name)).toString("base64");
  }
  const manifestBefore = fs.readFileSync(path.join(held.generationRoot, "manifest.json"), "utf8");

  const second = await importer.importCatalog({
    sourceDirectory: fixture.source,
    sessionGenerationId: first.generationId,
  });
  assert.equal(second.pendingRestart, true);
  for (const member of held.snapshot.members) {
    const now = fs.readFileSync(path.join(held.filesRoot, member.name)).toString("base64");
    assert.equal(now, before[member.name], `${member.name} was not modified in use`);
  }
  assert.equal(fs.readFileSync(path.join(held.generationRoot, "manifest.json"), "utf8"), manifestBefore);
  assert.equal((await store.loadGeneration(first.generationId)).snapshot.generationId, first.generationId);

  const startup = await store.beginStartup();
  assert.equal(startup.status, "valid");
  assert.equal(startup.loaded.snapshot.generationId, second.generationId);
  assert.equal(startup.loaded.pendingRestart, false);
});
