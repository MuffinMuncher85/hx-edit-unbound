"use strict";

// The release boundary: Line 6's catalog members and HX Edit reference data must never be bundled by the packaging
// configuration or live as data files in the app's source tree. User-imported generations stay outside release assets.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const CATALOG_MEMBERS = [
  "HelixModelDefs.bin",
  "HX_ModelCatalog.bin",
  "HelixControls.json",
  "HX_ModelCatalog.json",
  "Helix.sym",
];
const MODEL_FILE = "amp.models";

function sourceFiles(folder, out = []) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) sourceFiles(full, out);
    else out.push(full);
  }
  return out;
}

test("the packaging configuration does not bundle Line 6 catalog members or HX Edit reference data", () => {
  const files = manifest.build.files.join("\n");
  for (const name of [...CATALOG_MEMBERS, MODEL_FILE]) {
    assert.equal(files.includes(name), false, `build.files mentions ${name}`);
  }
  const extras = JSON.stringify(manifest.build.extraResources);
  assert.doesNotMatch(extras, /HX Edit|Line6|Line 6|icons_models|icons_category|\.models|Helix\.sym/i);
  assert.match(extras, /build\/backend/);
  assert.match(extras, /build\/renderer/);
  for (const target of ["mac", "win", "linux"]) {
    assert.ok(manifest.build[target], `build.${target} packaging target exists`);
  }
});

test("no catalog member file is a data file in the application source or resources", () => {
  const forbidden = new Set([...CATALOG_MEMBERS, MODEL_FILE, "cab.models", "cabmicirs.models"]);
  const offenders = [];
  for (const root of [path.join(ROOT, "src"), path.join(ROOT, "resources")]) {
    for (const file of sourceFiles(root)) {
      if (forbidden.has(path.basename(file))) offenders.push(path.relative(ROOT, file));
      if (
        file.includes(`${path.sep}icons_models${path.sep}`) ||
        file.includes(`${path.sep}icons_category${path.sep}`)
      ) {
        offenders.push(path.relative(ROOT, file));
      }
    }
  }
  assert.deepEqual(offenders, []);
});

test("user-imported catalog generations are stored under the per-user data root, never the release assets", () => {
  const bootstrap = fs.readFileSync(path.join(ROOT, "src", "main", "bootstrap.ts"), "utf8");
  assert.match(bootstrap, /catalogRoot:\s*path\.join\(userData,\s*"catalog"\)/);
  assert.doesNotMatch(bootstrap, /HX_EDIT_RES/);
});
