"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const { CatalogBootstrap } = require("../build/main/app/CatalogBootstrap");
const { CatalogDialog } = require("../build/main/app/CatalogDialog");
const { CatalogImporter } = require("../build/main/services/catalog/CatalogImporter");
const { CatalogStore } = require("../build/main/services/catalog/CatalogStore");
const fx = require("./fixtures/catalogFixtures.cjs");

function setup(config = {}) {
  const root = fx.tempRoot();
  const fixture = fx.syntheticCatalog(path.join(root, "fixture"));
  const store = new CatalogStore({ root: path.join(root, "catalog"), rendererRoot: fixture.renderer });
  const importer = new CatalogImporter({ store, rendererRoot: fixture.renderer });
  const dialog = new fx.FakeDialog();
  const configStore = new fx.MemoryConfig(config);
  const dialogFlow = new CatalogDialog({ appName: "Test", dialog, store, importer });
  const bootstrap = new CatalogBootstrap({
    appName: "Test",
    store,
    dialog: dialogFlow,
    configStore,
    paths: { findResources: () => null },
    env: {},
    platform: process.platform,
    logger: { log() {} },
  });
  return { root, fixture, store, importer, dialog, configStore, dialogFlow, bootstrap };
}

test("a new installation is explained and imports only after a selected directory is verified", async () => {
  const { fixture, store, dialog, bootstrap } = setup();
  dialog.messageResponses = [0, 0];
  dialog.openResponses = [{ canceled: false, filePaths: [fixture.source] }];

  const started = await bootstrap.resolve();
  assert.ok(started);
  assert.equal(started.source, "managed");
  assert.equal(started.snapshot.catalogProfile, "hx-edit-3.82");
  assert.match(dialog.messages[0].message, /needs the HX Edit 3\.82 reference data/i);
  assert.ok(dialog.messages.some((message) => message.message === "Imported"));
  assert.equal(dialog.opens[0].properties.includes("openDirectory"), true);
  assert.equal((await store.active()).status, "valid");
});

test("cancelling the directory picker returns to the choice without changing data", async () => {
  const { store, dialog, bootstrap } = setup();
  dialog.messageResponses = [0, 1];
  dialog.openResponses = [{ canceled: true, filePaths: [] }];

  const started = await bootstrap.resolve();
  assert.equal(started, null);
  assert.equal(dialog.messages.filter((message) => /needs the HX Edit 3\.82/.test(message.message)).length, 2);
  assert.deepEqual(await store.active(), { status: "none" });
});

test("cancelling the picker once then choosing a source still succeeds", async () => {
  const { fixture, dialog, bootstrap, store } = setup();
  dialog.messageResponses = [0, 0, 0];
  dialog.openResponses = [
    { canceled: true, filePaths: [] },
    { canceled: false, filePaths: [fixture.source] },
  ];

  const started = await bootstrap.resolve();
  assert.ok(started);
  assert.equal(started.source, "managed");
  assert.equal((await store.active()).status, "valid");
  assert.equal(dialog.opens.length, 2);
});

test("a selected directory is not treated as success until a usable Core snapshot is activated", async () => {
  const { root, dialog, bootstrap, store } = setup();
  const broken = fx.syntheticCatalog(path.join(root, "broken"), { omit: ["HelixModelDefs.bin"] });
  dialog.messageResponses = [0, 1];
  dialog.openResponses = [{ canceled: false, filePaths: [broken.source] }];

  const started = await bootstrap.resolve();
  assert.equal(started, null);
  assert.ok(dialog.messages.some((message) => message.message === "Catalog not imported"));
  assert.deepEqual(await store.active(), { status: "none" });
});

test("a Core-only source shows Imported with gaps, accepts Continue and reports the optional gap", async () => {
  const { root, dialog, bootstrap } = setup();
  const coreOnly = fx.syntheticCatalog(path.join(root, "core-only"), { omit: fx.HLX_MEMBERS });
  dialog.messageResponses = [0, 0];
  dialog.openResponses = [{ canceled: false, filePaths: [coreOnly.source] }];

  const started = await bootstrap.resolve();
  assert.ok(started);
  const gaps = dialog.messages.find((message) => message.message === "Imported with gaps");
  assert.ok(gaps, "the result is not reported as a complete import");
  assert.deepEqual(gaps.buttons, ["Continue", "Choose Another Source…"]);
  const readiness = Object.fromEntries(started.readiness.map((item) => [item.capability, item.state]));
  assert.equal(readiness.core, "available");
  assert.equal(readiness.hlx, "incomplete");
});

test("Choose Another Source after a gap replaces the candidate when the next source is complete", async () => {
  const { root, dialog, bootstrap, store } = setup();
  const coreOnly = fx.syntheticCatalog(path.join(root, "core-only"), { omit: fx.HLX_MEMBERS });
  const complete = fx.syntheticCatalog(path.join(root, "complete"));
  dialog.messageResponses = [0, 1, 0];
  dialog.openResponses = [
    { canceled: false, filePaths: [coreOnly.source] },
    { canceled: false, filePaths: [complete.source] },
  ];

  const started = await bootstrap.resolve();
  assert.ok(started);
  assert.equal(
    started.readiness.every((item) => item.state === "available"),
    true,
  );
  assert.equal(dialog.opens.length, 2);
  const active = await store.active();
  assert.equal(active.loaded.snapshot.generationId, started.snapshot.generationId);
});
