"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { CatalogStore } = require("../build/main/services/catalog/CatalogStore");
const { CatalogImporter } = require("../build/main/services/catalog/CatalogImporter");
const fx = require("./fixtures/catalogFixtures.cjs");

test("a complete import stays usable through a fresh store after the source is renamed or deleted", async () => {
  const root = fx.tempRoot();
  const fixture = fx.syntheticCatalog(path.join(root, "fixture"));
  const catalogRoot = path.join(root, "catalog");
  const store = new CatalogStore({ root: catalogRoot, rendererRoot: fixture.renderer });
  const importer = new CatalogImporter({ store, rendererRoot: fixture.renderer });
  const result = await importer.importCatalog({ sourceDirectory: fixture.source });
  assert.equal(result.state, "activated");

  const moved = `${fixture.source}-moved-away`;
  fs.renameSync(fixture.source, moved);
  const reopened = new CatalogStore({ root: catalogRoot, rendererRoot: fixture.renderer });
  const active = await reopened.active();
  assert.equal(active.status, "valid");
  assert.equal(active.loaded.snapshot.generationId, result.generationId);
  assert.equal(
    active.loaded.readiness.every((item) => item.state === "available"),
    true,
  );
  assert.equal(active.loaded.filesRoot, path.join(catalogRoot, "generations", result.generationId, "files"));
  for (const name of fx.CORE_MEMBERS) {
    assert.equal(fs.existsSync(path.join(active.loaded.filesRoot, name)), true, name);
  }

  fs.rmSync(moved, { recursive: true, force: true });
  const afterDelete = await reopened.active();
  assert.equal(afterDelete.status, "valid");
  assert.equal(afterDelete.loaded.snapshot.generationId, result.generationId);
});

test("the managed import records only member names and no source path in the manifest or state", async () => {
  const root = fx.tempRoot();
  const fixture = fx.syntheticCatalog(path.join(root, "fixture"));
  const store = new CatalogStore({ root: path.join(root, "catalog"), rendererRoot: fixture.renderer });
  const importer = new CatalogImporter({ store, rendererRoot: fixture.renderer });
  const result = await importer.importCatalog({ sourceDirectory: fixture.source });
  assert.equal(result.state, "activated");

  const manifest = fs.readFileSync(path.join(store.generationsDir, result.generationId, "manifest.json"), "utf8");
  assert.equal(manifest.includes(fixture.source), false);
  assert.equal(manifest.includes(root), false);
  const state = fs.readFileSync(store.statePath, "utf8");
  assert.equal(state.includes(fixture.source), false);
  for (const member of JSON.parse(manifest).members) {
    assert.equal(member.name.includes("/"), false);
    assert.equal(member.name.includes("\\"), false);
  }
});
