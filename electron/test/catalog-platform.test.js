"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { CatalogStore } = require("../build/main/services/catalog/CatalogStore");
const { CatalogImporter } = require("../build/main/services/catalog/CatalogImporter");
const fx = require("./fixtures/catalogFixtures.cjs");

for (const platform of ["win32", "darwin", "linux"]) {
  test(`a source and catalog root with spaces and non-ASCII names persist on ${platform}`, async () => {
    const root = fx.tempRoot(`hx-${platform}-catalog-`);
    const userData = path.join(root, "Application Support (é)");
    const fixture = fx.syntheticCatalog(path.join(userData, "HX Edit res with space"), {});
    const catalogRoot = path.join(userData, "catalog store");
    const store = new CatalogStore({ root: catalogRoot, rendererRoot: fixture.renderer });
    const importer = new CatalogImporter({ store, rendererRoot: fixture.renderer });

    const result = await importer.importCatalog({ sourceDirectory: fixture.source });
    assert.equal(result.state, "activated");
    assert.equal(path.isAbsolute(store.statePath), true);
    assert.equal(fs.existsSync(store.statePath), true);
    assert.equal(path.basename(result.generationId).includes(path.sep), false);
    const state = JSON.parse(fs.readFileSync(store.statePath, "utf8"));
    assert.equal(state.activeGeneration, result.generationId);
    assert.equal(state.activeGeneration.includes(fixture.source), false);

    fs.renameSync(fixture.source, `${fixture.source}-removed`);
    const reopened = new CatalogStore({ root: catalogRoot, rendererRoot: fixture.renderer });
    const active = await reopened.active();
    assert.equal(active.status, "valid");
    assert.equal(active.loaded.snapshot.generationId, result.generationId);
    assert.equal(
      active.loaded.readiness.every((item) => item.state === "available"),
      true,
    );
  });
}

test("platform-shaped path separators are preserved when reporting a legacy folder", async () => {
  const { legacyCatalogSource } = require("../build/main/app/LegacyCatalogSource");
  const seen = [];
  const result = legacyCatalogSource({
    config: { resources: "placeholder" },
    env: { HX_EDIT_UNBOUND_RESOURCES: "C:\\Users\\Player\\HX Edit\\res" },
    platform: "win32",
    paths: {
      findResources(options) {
        seen.push(options.override);
        return "C:\\Users\\Player\\HX Edit\\res";
      },
    },
  });
  assert.equal(result, "C:\\Users\\Player\\HX Edit\\res");
  assert.equal(seen[0], "C:\\Users\\Player\\HX Edit\\res");
});
