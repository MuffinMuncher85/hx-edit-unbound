"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { CatalogBootstrap } = require("../build/main/app/CatalogBootstrap");
const { CatalogDialog } = require("../build/main/app/CatalogDialog");
const { CatalogImporter } = require("../build/main/services/catalog/CatalogImporter");
const { CatalogStore } = require("../build/main/services/catalog/CatalogStore");
const fx = require("./fixtures/catalogFixtures.cjs");

function clearLegacy(configStore) {
  const config = configStore.load();
  if (typeof config.resources !== "string") return;
  const { resources: _removed, ...rest } = config;
  configStore.save(rest);
}

function setup(options = {}) {
  const root = options.root ?? fx.tempRoot();
  const fixture = options.fixture ?? fx.syntheticCatalog(path.join(root, "fixture"));
  const store = options.store ?? new CatalogStore({ root: path.join(root, "catalog"), rendererRoot: fixture.renderer });
  const importer = options.importer ?? new CatalogImporter({ store, rendererRoot: fixture.renderer });
  const dialog = options.dialog ?? new fx.FakeDialog();
  const configStore = options.configStore ?? new fx.MemoryConfig(options.config ?? {});
  const finder = { calls: 0, result: options.legacy === undefined ? fixture.source : options.legacy };
  const dialogFlow =
    options.dialogFlow ??
    new CatalogDialog({
      appName: "Test",
      dialog,
      store,
      importer,
      onActivated: () => clearLegacy(configStore),
    });
  const bootstrap =
    options.bootstrap ??
    new CatalogBootstrap({
      appName: "Test",
      store,
      dialog: dialogFlow,
      configStore,
      paths: {
        findResources: () => {
          finder.calls += 1;
          return finder.result;
        },
      },
      env: options.env ?? {},
      platform: process.platform,
      logger: { log() {} },
    });
  return { root, fixture, store, importer, dialog, configStore, dialogFlow, bootstrap, finder };
}

test("an existing legacy setup is offered one migration and Not Now keeps the direct source", async () => {
  const { fixture, dialog, configStore, bootstrap, store } = setup({ config: { resources: "placeholder" } });
  dialog.messageResponses = [1];
  const started = await bootstrap.resolve();
  assert.ok(started);
  assert.equal(started.source, "legacy");
  assert.equal(started.resources, fixture.source);
  assert.equal(started.snapshot, null);
  assert.deepEqual(dialog.messages[0].buttons, ["Migrate Now", "Not Now"]);
  assert.equal(configStore.load().catalogMigrationOffered, true);
  assert.equal(configStore.load().resources, "placeholder");
  assert.deepEqual(await store.active(), { status: "none" });
});

test("a declined migration offer is not shown again on the next startup", async () => {
  const { dialog, bootstrap, finder } = setup({ config: { resources: "placeholder" } });
  dialog.messageResponses = [1];
  await bootstrap.resolve();
  const messagesBefore = dialog.messages.length;
  const started = await bootstrap.resolve();
  assert.equal(started.source, "legacy");
  assert.equal(dialog.messages.length, messagesBefore);
  assert.equal(finder.calls, 2);
});

test("Migrate Now imports from the remembered source and clears the legacy setting", async () => {
  const { fixture, dialog, configStore, bootstrap, store } = setup({ config: { resources: "placeholder" } });
  dialog.messageResponses = [0, 0];
  const started = await bootstrap.resolve();
  assert.ok(started);
  assert.equal(started.source, "managed");
  assert.equal(dialog.opens.length, 0, "migration uses the remembered folder, not a fresh picker");
  assert.equal(configStore.load().resources, undefined);
  assert.equal(configStore.load().catalogMigrationOffered, true);
  const active = await store.active();
  assert.equal(active.status, "valid");
  assert.equal(active.loaded.filesRoot.includes("generations"), true);
  assert.equal(fixture.source.includes("generations"), false);
});

test("a failed migration preserves the legacy setup and activates nothing", async () => {
  const root = fx.tempRoot();
  const broken = fx.syntheticCatalog(path.join(root, "broken"), { omit: ["HelixModelDefs.bin"] });
  const { dialog, configStore, bootstrap, store } = setup({
    root,
    fixture: broken,
    config: { resources: "placeholder" },
    legacy: broken.source,
  });
  dialog.messageResponses = [0, 1];
  const started = await bootstrap.resolve();
  assert.ok(started);
  assert.equal(started.source, "legacy");
  assert.equal(configStore.load().resources, "placeholder");
  assert.deepEqual(await store.active(), { status: "none" });
});

test("after a failed migration the user can choose another source and retry successfully", async () => {
  const root = fx.tempRoot();
  const broken = fx.syntheticCatalog(path.join(root, "broken"), { omit: ["HelixModelDefs.bin"] });
  const good = fx.syntheticCatalog(path.join(root, "good"));
  const { dialog, configStore, bootstrap, store } = setup({
    root,
    fixture: broken,
    config: { resources: "placeholder" },
    legacy: broken.source,
  });
  dialog.messageResponses = [0, 0, 0];
  dialog.openResponses = [{ canceled: false, filePaths: [good.source] }];
  const started = await bootstrap.resolve();
  assert.ok(started);
  assert.equal(started.source, "managed");
  assert.equal(
    started.readiness.every((item) => item.state === "available"),
    true,
  );
  assert.equal(configStore.load().resources, undefined);
  assert.equal((await store.active()).status, "valid");
});

test("a declined migration stays reachable through the Catalog action", async () => {
  const root = fx.tempRoot();
  const complete = fx.syntheticCatalog(path.join(root, "complete"));
  const { dialog, configStore, dialogFlow, bootstrap, store } = setup({
    root,
    fixture: complete,
    config: { resources: "placeholder" },
    legacy: complete.source,
  });
  dialog.messageResponses = [1];
  const declined = await bootstrap.resolve();
  assert.equal(declined.source, "legacy");

  dialog.messageResponses = [0, 0];
  dialog.openResponses = [{ canceled: false, filePaths: [complete.source] }];
  await dialogFlow.showStatus();
  assert.equal((await store.active()).status, "valid");
  assert.equal(configStore.load().resources, undefined);

  const later = await bootstrap.resolve();
  assert.equal(later.source, "managed");
});

test("a valid managed snapshot ignores the saved legacy source, environment and discovery", async () => {
  const root = fx.tempRoot();
  const fixture = fx.syntheticCatalog(path.join(root, "fixture"));
  const store = new CatalogStore({ root: path.join(root, "catalog"), rendererRoot: fixture.renderer });
  const importer = new CatalogImporter({ store, rendererRoot: fixture.renderer });
  await importer.importCatalog({ sourceDirectory: fixture.source });
  const { dialog, bootstrap, finder, configStore } = setup({
    root,
    fixture,
    store,
    importer,
    config: { resources: "/remembered/legacy" },
    env: { HX_EDIT_UNBOUND_RESOURCES: "/environment/legacy" },
  });
  const started = await bootstrap.resolve();
  assert.equal(started.source, "managed");
  assert.equal(dialog.messages.length, 0);
  assert.equal(finder.calls, 0);
  assert.equal(configStore.load().resources, "/remembered/legacy");
});

test("an invalid managed snapshot never falls back to a valid legacy source", async () => {
  const root = fx.tempRoot();
  const fixture = fx.syntheticCatalog(path.join(root, "fixture"));
  const store = new CatalogStore({ root: path.join(root, "catalog"), rendererRoot: fixture.renderer });
  const importer = new CatalogImporter({ store, rendererRoot: fixture.renderer });
  const imported = await importer.importCatalog({ sourceDirectory: fixture.source });
  fs.writeFileSync(path.join(store.generationsDir, imported.generationId, "files", "Helix.sym"), '{"tampered":true}');
  const { dialog, bootstrap, finder } = setup({
    root,
    fixture,
    store,
    importer,
    config: { resources: fixture.source },
    legacy: fixture.source,
  });
  dialog.messageResponses = [1];
  const started = await bootstrap.resolve();
  assert.equal(started, null);
  assert.equal(finder.calls, 0, "the legacy source is not even consulted");
  assert.match(dialog.messages[0].message, /managed catalog could not be used/i);
  assert.equal(
    dialog.messages.some((message) => message.message.includes("Migrate")),
    false,
  );
  assert.equal((await store.active()).status, "invalid");
});

test("an invalid managed snapshot can be repaired with a newly chosen source", async () => {
  const root = fx.tempRoot();
  const fixture = fx.syntheticCatalog(path.join(root, "fixture"));
  const store = new CatalogStore({ root: path.join(root, "catalog"), rendererRoot: fixture.renderer });
  const importer = new CatalogImporter({ store, rendererRoot: fixture.renderer });
  const imported = await importer.importCatalog({ sourceDirectory: fixture.source });
  fs.rmSync(path.join(store.generationsDir, imported.generationId, "files", "Helix.sym"));
  const { dialog, bootstrap } = setup({ root, fixture, store, importer });
  dialog.messageResponses = [0, 0];
  dialog.openResponses = [{ canceled: false, filePaths: [fixture.source] }];
  const started = await bootstrap.resolve();
  assert.ok(started);
  assert.equal(started.source, "managed");
  assert.equal((await store.active()).status, "valid");
});
