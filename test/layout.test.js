"use strict";

// The Electron app keeps the main process, preload scripts, renderer code and shared contracts in separate folders.
// The relative paths in those folders are what Electron loads, so the layout is part of the app's wiring.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "src");
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

test("Electron source is split into main, preload, renderer and shared folders", () => {
  const entries = fs.readdirSync(SRC, { withFileTypes: true });
  assert.deepEqual(
    entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort(),
    ["domain", "main", "preload", "renderer", "shared"],
  );
  assert.deepEqual(
    entries.filter((entry) => entry.isFile()).map((entry) => entry.name),
    [],
  );
  assert.equal(manifest.main, "build/main/main.js");
  const mainEntries = fs.readdirSync(path.join(SRC, "main"), { withFileTypes: true });
  assert.deepEqual(
    mainEntries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort(),
    ["app", "ipc", "services", "workers"],
  );
  assert.deepEqual(
    mainEntries
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .sort(),
    ["bootstrap.ts", "main.ts"],
  );
  for (const file of [
    "main/main.ts",
    "main/bootstrap.ts",
    "main/ipc/index.ts",
    "main/workers/README.md",
    "main/ipc/IpcRouter.ts",
    "main/ipc/LibraryIpcController.ts",
    "main/ipc/PresetIpcController.ts",
    "main/ipc/SessionIpcController.ts",
    "main/ipc/ToneKeyIpcController.ts",
    "main/app/Application.ts",
    "main/app/WindowManager.ts",
    "main/app/MenuBuilder.ts",
    "main/app/BackendBootstrap.ts",
    "main/services/AppProtocolService.ts",
    "main/services/BackendProcessManager.ts",
    "main/services/ConfigStore.ts",
    "main/services/DesktopLogger.ts",
    "main/services/LibraryDialogService.ts",
    "main/services/PathResolver.ts",
    "main/services/ToneKeyStore.ts",
    "main/services/paths.ts",
    "preload/preload.ts",
    "preload/key-preload.ts",
    "preload/bridge.ts",
    "renderer/workbench.html",
    "renderer/focus_view.html",
    "renderer/key.html",
  ]) {
    assert.ok(fs.statSync(path.join(SRC, file)).isFile(), file);
  }
});

test("main and preload use the shared IPC channel names rather than private copies", () => {
  const { IPC_CHANNELS } = require("../build/shared/ipc");
  const channels = Object.values(IPC_CHANNELS);
  assert.equal(new Set(channels).size, channels.length);
  assert.ok(channels.every((channel) => channel.startsWith("hx:")));

  const sources = [
    "main/ipc/LibraryIpcController.ts",
    "main/ipc/PresetIpcController.ts",
    "main/ipc/ToneKeyIpcController.ts",
    "main/ipc/SessionIpcController.ts",
    "main/app/WindowManager.ts",
    "preload/preload.ts",
    "preload/key-preload.ts",
    "preload/bridge.ts",
  ].map((file) => fs.readFileSync(path.join(SRC, file), "utf8").replace(/\/\/.*$/gm, ""));
  for (const source of sources) {
    assert.match(source, /from "(?:\.\.\/)+shared\/ipc(?:\/channels)?"/);
    assert.doesNotMatch(source, /['"]hx:/);
  }
});

test("the app icons and Electron preload paths use the new folders", () => {
  const paths = require("../build/main/services/paths");
  assert.equal(paths.repoRoot(), ROOT);
  for (const file of ["icon.png", "icon.ico"]) {
    assert.ok(fs.statSync(path.join(ROOT, "resources", file)).isFile(), file);
  }
  const bootstrap = fs.readFileSync(path.join(SRC, "main", "bootstrap.ts"), "utf8");
  assert.match(bootstrap, /path\.join\(__dirname, "\.\.", "preload", "preload\.js"\)/);
  assert.match(bootstrap, /path\.join\(__dirname, "\.\.", "preload", "key-preload\.js"\)/);
  assert.match(bootstrap, /path\.join\(app\.getAppPath\(\), "src", "renderer", "key\.html"\)/);
});
