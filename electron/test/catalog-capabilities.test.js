"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const { CatalogBootstrap } = require("../build/main/app/CatalogBootstrap");
const { CatalogDialog } = require("../build/main/app/CatalogDialog");
const { CatalogImporter } = require("../build/main/services/catalog/CatalogImporter");
const { CatalogStore } = require("../build/main/services/catalog/CatalogStore");
const fx = require("./fixtures/catalogFixtures.cjs");

function hash(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

test("a Core-only catalog starts the editor, reports .hlx unavailable, then repairs to .hlx-capable", async () => {
  const root = fx.tempRoot();
  const coreOnly = fx.syntheticCatalog(path.join(root, "core-only"), { omit: fx.HLX_MEMBERS });
  const complete = fx.syntheticCatalog(path.join(root, "complete"));
  const store = new CatalogStore({ root: path.join(root, "catalog"), rendererRoot: coreOnly.renderer });
  const importer = new CatalogImporter({ store, rendererRoot: coreOnly.renderer });
  const dialog = new fx.FakeDialog();
  const dialogFlow = new CatalogDialog({ appName: "Test", dialog, store, importer });
  const bootstrap = new CatalogBootstrap({
    appName: "Test",
    store,
    dialog: dialogFlow,
    configStore: new fx.MemoryConfig(),
    paths: { findResources: () => null },
    env: {},
    platform: process.platform,
    logger: { log() {} },
  });

  dialog.messageResponses = [0, 0];
  dialog.openResponses = [{ canceled: false, filePaths: [coreOnly.source] }];
  const started = await bootstrap.resolve();
  assert.ok(started);
  assert.equal(started.source, "managed");
  assert.ok(fs.existsSync(path.join(started.resources, "HelixModelDefs.bin")));
  const readiness = Object.fromEntries(started.readiness.map((item) => [item.capability, item.state]));
  assert.deepEqual(readiness, { core: "available", live: "available", hlx: "incomplete", floorArt: "available" });
  const hlx = started.readiness.find((item) => item.capability === "hlx");
  assert.ok(hlx.missing.includes("HX_ModelCatalog.json"));
  const firstGeneration = started.snapshot.generationId;
  const coreBefore = fs.readFileSync(path.join(started.resources, "HelixModelDefs.bin"));

  dialog.messageResponses = [0, 0, 0];
  dialog.openResponses = [{ canceled: false, filePaths: [complete.source] }];
  await dialogFlow.showStatus();
  const active = await store.active();
  assert.equal(active.status, "valid");
  assert.notEqual(active.loaded.snapshot.generationId, firstGeneration);
  assert.equal(
    active.loaded.readiness.every((item) => item.state === "available"),
    true,
  );
  assert.deepEqual(fs.readFileSync(path.join(active.loaded.filesRoot, "HelixModelDefs.bin")), coreBefore);
  assert.equal(
    hash(path.join(active.loaded.filesRoot, "HelixModelDefs.bin")),
    hash(path.join(store.generationsDir, firstGeneration, "files", "HelixModelDefs.bin")),
  );
});
