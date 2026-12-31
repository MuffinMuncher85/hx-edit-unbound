"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const paths = require("../build/main/services/paths");

function tempDir(prefix = "hx-paths-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeResources(folder) {
  fs.mkdirSync(folder, { recursive: true });
  for (const name of paths.RESOURCE_MARKERS) fs.writeFileSync(path.join(folder, name), "");
  return folder;
}

test("backendRoot is the staged bundle or the checkout root", () => {
  const root = tempDir();
  assert.equal(paths.backendRoot({ packaged: false, root, env: {} }), root);
  const bundle = path.join(root, "build", "backend");
  fs.mkdirSync(path.join(bundle, "sidecar", "nam"), { recursive: true });
  fs.writeFileSync(path.join(bundle, "sidecar", "nam", "server.py"), "");
  assert.equal(paths.backendRoot({ packaged: false, root, env: {} }), bundle);
  assert.equal(
    paths.backendRoot({
      packaged: true,
      resourcesPath: "/Applications/HX Edit Unbound.app/Contents/Resources",
      root,
      env: {},
    }),
    path.join("/Applications/HX Edit Unbound.app/Contents/Resources", "backend"),
  );
  assert.equal(
    paths.backendRoot({ packaged: true, resourcesPath: "/x", root, env: { HX_EDIT_UNBOUND_BACKEND: "/custom" } }),
    path.resolve("/custom"),
  );
});

test("rendererRoot is src/renderer in a checkout and the unpacked app files when packaged", () => {
  const root = "/checkout";
  assert.equal(paths.rendererRoot({ packaged: false, root }), path.join(root, "src", "renderer"));
  assert.equal(
    paths.rendererRoot({ packaged: true, resourcesPath: "/Applications/HX Edit Unbound.app/Contents/Resources", root }),
    path.join("/Applications/HX Edit Unbound.app/Contents/Resources", "app.asar.unpacked", "src", "renderer"),
  );
});

test("rendererPageRoot is the Vite build in a checkout and Resources/renderer when packaged", () => {
  const root = "/checkout";
  assert.equal(paths.rendererPageRoot({ packaged: false, root }), path.join(root, "build", "renderer"));
  assert.equal(
    paths.rendererPageRoot({
      packaged: true,
      resourcesPath: "/Applications/HX Edit Unbound.app/Contents/Resources",
      root,
    }),
    path.join("/Applications/HX Edit Unbound.app/Contents/Resources", "renderer"),
  );
});

test("the NAM sidecar and converter are in the repo in a checkout and under Resources/backend when packaged", () => {
  const root = "/checkout";
  assert.equal(
    paths.namSidecarScript({ packaged: false, root, env: {} }),
    path.join(root, "sidecar", "nam", "server.py"),
  );
  assert.equal(
    paths.namConverterScript({ packaged: false, root, env: {} }),
    path.join(root, "sidecar", "nam", "vendor", "helix-lt-nam", "nam2ir.py"),
  );
  assert.equal(
    paths.namSidecarScript({
      packaged: true,
      resourcesPath: "/Applications/HX Edit Unbound.app/Contents/Resources",
      root,
      env: {},
    }),
    path.join("/Applications/HX Edit Unbound.app/Contents/Resources", "backend", "sidecar", "nam", "server.py"),
  );
  assert.equal(
    paths.namConverterScript({
      packaged: true,
      resourcesPath: "/Applications/HX Edit Unbound.app/Contents/Resources",
      root,
      env: {},
    }),
    path.join(
      "/Applications/HX Edit Unbound.app/Contents/Resources",
      "backend",
      "sidecar",
      "nam",
      "vendor",
      "helix-lt-nam",
      "nam2ir.py",
    ),
  );
});

test("the NAM sidecar and converter follow HX_EDIT_UNBOUND_BACKEND in a checkout", () => {
  const backend = path.resolve("/tmp", "custom-backend");
  assert.equal(
    paths.namSidecarScript({ packaged: false, env: { HX_EDIT_UNBOUND_BACKEND: backend } }),
    path.join(backend, "sidecar", "nam", "server.py"),
  );
  assert.equal(
    paths.namConverterScript({ packaged: false, env: { HX_EDIT_UNBOUND_BACKEND: backend } }),
    path.join(backend, "sidecar", "nam", "vendor", "helix-lt-nam", "nam2ir.py"),
  );
});

test("resourceCandidates looks where HX Edit 3.82 installs on macOS", () => {
  const candidates = paths.resourceCandidates({ platform: "darwin", home: "/Users/player", env: {} });
  assert.ok(candidates.includes("/Applications/Line6/HX Edit.app/Contents/Resources"));
  assert.ok(
    candidates.includes(path.join("/Users/player", "Applications", "Line6", "HX Edit.app", "Contents", "Resources")),
  );
  assert.ok(candidates.includes(path.join("/Users/player", "Library", "Application Support", "HX Edit NAM", "res")));
});

test("findResources picks a res folder holding the catalog files, and the override first", () => {
  const root = tempDir();
  const home = path.join(root, "home");
  const app = path.join(home, "Applications", "Line6", "HX Edit.app");
  const res = makeResources(path.join(app, "Contents", "Resources"));
  fs.writeFileSync(path.join(app, "Contents", "Info.plist"), "");
  assert.equal(paths.findResources({ platform: "darwin", home, env: {}, override: app }), res);
  const fallback = paths.findResources({ platform: "darwin", home, env: {}, override: path.join(root, "nowhere") });
  assert.ok(fallback === res || paths.isResources(fallback));
  const found = paths.findResources({ platform: "darwin", home: path.join(root, "empty"), env: {} });
  assert.ok(found === null || paths.isResources(found));
});

test("normalizeResources accepts the app, its Contents, its Resources or res itself", () => {
  const root = tempDir();
  const app = path.join(root, "HX Edit.app");
  const res = makeResources(path.join(app, "Contents", "Resources"));
  assert.equal(paths.normalizeResources(app), res);
  assert.equal(paths.normalizeResources(path.join(app, "Contents")), res);
  assert.equal(paths.normalizeResources(res), res);
  assert.equal(paths.normalizeResources(path.join(root, "nowhere")), null);
});

test("dataFolder is the folder the app and sidecar share", () => {
  assert.equal(
    paths.dataFolder({ platform: "darwin", home: "/Users/player", env: {} }),
    path.join("/Users/player", "Library", "Application Support", "HX Edit NAM"),
  );
  assert.equal(
    paths.dataFolder({ platform: "win32", home: "/home/player", env: { LOCALAPPDATA: "/local" } }),
    path.join("/local", "HX Edit NAM"),
  );
});
