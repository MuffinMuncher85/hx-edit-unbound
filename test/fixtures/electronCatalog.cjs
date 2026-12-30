"use strict";

// Prepares an isolated Electron smoke workspace whose per-user catalog is a synthetic managed generation. The
// generated source is deleted before the app starts, proving no HX Edit installation or source path is needed.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { CatalogStore } = require("../../build/main/services/catalog/CatalogStore");
const { CatalogImporter } = require("../../build/main/services/catalog/CatalogImporter");
const fx = require("./catalogFixtures.cjs");

/** The userData folder Electron resolves for the app under an isolated workspace and progress env. */
function electronUserData(workspace) {
  if (process.platform === "darwin") return path.join(workspace, "Library", "Application Support", "HX Edit Unbound");
  if (process.platform === "win32") return path.join(workspace, "appdata", "HX Edit Unbound");
  return path.join(workspace, "config", "HX Edit Unbound");
}

/** Create and import a synthetic managed catalog, delete its source, then return isolated env for Electron. */
async function prepareElectronWorkspace(workspace) {
  const config = path.join(workspace, "config");
  const local = path.join(workspace, "local");
  const appdata = path.join(workspace, "appdata");
  for (const folder of [config, local, appdata]) fs.mkdirSync(folder, { recursive: true });
  const userData = electronUserData(workspace);
  fs.mkdirSync(userData, { recursive: true });
  const fixture = fx.syntheticCatalog(path.join(workspace, "catalog source"));
  const store = new CatalogStore({ root: path.join(userData, "catalog"), rendererRoot: fixture.renderer });
  const importer = new CatalogImporter({ store, rendererRoot: fixture.renderer });
  const result = await importer.importCatalog({ sourceDirectory: fixture.source });
  if (result.state !== "activated") throw new Error(`synthetic catalog seed failed: ${result.message}`);
  fs.rmSync(fixture.source, { recursive: true, force: true });
  const env = {
    ...process.env,
    HOME: workspace,
    USERPROFILE: workspace,
    XDG_CONFIG_HOME: config,
    LOCALAPPDATA: local,
    APPDATA: appdata,
    HX_UNBOUND_USER_DATA: userData,
  };
  delete env.HX_EDIT_RES;
  delete env.HX_EDIT_UNBOUND_RESOURCES;
  return env;
}

/** A fresh workspace directory for an Electron catalog smoke. */
function workspace() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "hx-electron-catalog-"));
}

module.exports = { electronUserData, prepareElectronWorkspace, workspace };
