"use strict";

// The repository root is the Electron project. Root `npm install` installs the app's npm dependencies and its
// postinstall installs the backend's Python requirements into the root .venv.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const lock = JSON.parse(fs.readFileSync(path.join(ROOT, "package-lock.json"), "utf8"));
const setupScript = fs.readFileSync(path.join(ROOT, "scripts", "setup-dependencies.mjs"), "utf8");

test("root manifest wires the setup commands and is the one Electron manifest", () => {
  assert.equal(fs.existsSync(path.join(ROOT, "frontend")), false);
  assert.equal(manifest.workspaces, undefined);
  assert.equal(manifest.name, "hx-unbound-electron");
  assert.equal(manifest.main, "build/main/main.js");
  assert.equal(manifest.scripts.setup, "node scripts/setup-dependencies.mjs");
  assert.equal(manifest.scripts.postinstall, "node scripts/setup-dependencies.mjs --backend-only");
  assert.equal(manifest.scripts["install:frontend"], "node scripts/setup-dependencies.mjs --frontend-only");
  assert.equal(manifest.scripts["install:backend"], "node scripts/setup-dependencies.mjs --backend-only");
  assert.equal(manifest.scripts["dist:linux"], "bash scripts/build-linux.sh");
  for (const name of ["build", "start", "devtools", "test"])
    assert.equal(typeof manifest.scripts[name], "string", name);
  assert.match(manifest.scripts.start, /npm run build && electron \./);
});

test("the root manifest and lockfile use electron-builder's valid lowercase package name", () => {
  assert.equal(lock.name, "hx-unbound-electron");
  assert.equal(lock.version, manifest.version);
  assert.equal(lock.packages[""].name, "hx-unbound-electron");
  assert.equal(lock.packages[""].hasInstallScript, true);
  assert.equal(lock.packages[""].dependencies.react, manifest.dependencies.react);
  assert.equal(lock.packages[""].devDependencies.electron, manifest.devDependencies.electron);
});

test("root setup script installs npm dependencies at the root and backend requirements into .venv", () => {
  assert.doesNotMatch(setupScript, /const FRONTEND = path\.join\(ROOT, "frontend"\)/);
  assert.doesNotMatch(setupScript, /"frontend"/);
  assert.match(setupScript, /cwd: ROOT/);
  assert.match(setupScript, /"npm"|"npm\.cmd"/);
  assert.match(setupScript, /--ignore-scripts/);
  assert.doesNotMatch(setupScript, /--workspace/);
  assert.match(setupScript, /requirements-dev\.txt/);
  assert.match(setupScript, /"-m", "pip", "install"/);
  assert.match(setupScript, /VENV = path\.join\(ROOT, "\.venv"\)/);
});

test("the process TypeScript and Vitest configs live under config and are wired by npm scripts", () => {
  const names = [
    "tsconfig.main.json",
    "tsconfig.preload.json",
    "tsconfig.renderer.json",
    "tsconfig.test.json",
    "vitest.config.ts",
  ];
  for (const name of names) {
    assert.ok(fs.existsSync(path.join(ROOT, "config", name)), name);
  }
  for (const name of names) {
    assert.equal(fs.existsSync(path.join(ROOT, name)), false, name);
  }
  assert.ok(fs.existsSync(path.join(ROOT, "tsconfig.base.json")));
  assert.match(manifest.scripts["build:main"], /tsc -p config\/tsconfig\.main\.json/);
  assert.match(manifest.scripts["build:preload"], /tsc -p config\/tsconfig\.preload\.json/);
  assert.match(manifest.scripts.typecheck, /config\/tsconfig\.main\.json[\s\S]*config\/tsconfig\.test\.json/);
  assert.match(manifest.scripts["test:unit"], /vitest run --config config\/vitest\.config\.ts/);
});

test("the build scripts, Vite config and electron-builder config are wired", () => {
  for (const name of ["after-pack.js", "build-macos.sh", "build-windows.py", "build-linux.sh", "bundle-backend.py"]) {
    assert.ok(fs.existsSync(path.join(ROOT, "scripts", name)), name);
  }
  assert.ok(fs.existsSync(path.join(ROOT, "vite.config.ts")));
  assert.ok(fs.existsSync(path.join(ROOT, "package-lock.json")));
  assert.equal(manifest.build.appId, "com.hxeditunbound.desktop");
  assert.equal(fs.existsSync(path.join(ROOT, "electron-builder.config.cjs")), false);
  assert.match(
    fs.readFileSync(path.join(ROOT, "scripts", "build-macos.sh"), "utf8"),
    /--config "\$REPO\/config\/electron-builder\.config\.cjs"/,
  );
  assert.match(
    fs.readFileSync(path.join(ROOT, "scripts", "build-windows.py"), "utf8"),
    /REPO \/ "config" \/ "electron-builder\.config\.cjs"/,
  );
  assert.match(
    fs.readFileSync(path.join(ROOT, "scripts", "build-linux.sh"), "utf8"),
    /bundle-backend\.py" --arch "\$ARCH" "\$@"/,
  );

  const builderConfig = require(path.join(ROOT, "config", "electron-builder.config.cjs"));
  assert.equal(builderConfig.appId, "com.hxeditunbound.desktop");
  assert.equal(typeof builderConfig.afterPack, "function");
  assert.deepEqual(builderConfig.extraResources, [
    { from: "build/backend", to: "backend" },
    { from: "build/renderer", to: "renderer" },
  ]);
  assert.deepEqual(builderConfig.asarUnpack, ["src/renderer/**/*", "node_modules/usb/**/*"]);
  assert.equal(builderConfig.directories.buildResources, "resources");
  assert.equal(builderConfig.mac.icon, "resources/icon.icns");
  assert.equal(builderConfig.win.icon, "resources/icon.ico");
  assert.equal(manifest.build.appId, builderConfig.appId);
});
