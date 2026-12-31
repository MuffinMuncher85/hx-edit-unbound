// The main-process composition root: build every concrete Electron adapter once and hand it to the Application.

import fs from "node:fs";
import path from "node:path";
import { app, BrowserWindow, Menu, dialog, ipcMain, nativeImage, protocol, shell } from "electron";
import type { MessageBoxOptions, OpenDialogOptions, SaveDialogOptions } from "electron";

import { Application } from "./app/Application";
import { ConfigStore } from "./services/ConfigStore";
import { DesktopLogger } from "./services/DesktopLogger";
import { PathResolver } from "./services/PathResolver";
import { ToneKeyStore } from "./services/ToneKeyStore";
import type { DialogAdapter, NativeImageAdapter, NativeImageLike } from "./services/LibraryDialogService";
import type { DialogLike } from "./app/DialogLike";

const APP_NAME = "HX Edit Unbound - Electron";
const WINDOW_TITLE = "HX Edit Unbound — Workbench";
const PROJECT_URL = "https://github.com/larry-lw-chan/HX-Unbound-Electron";
const DOCS_URL = `${PROJECT_URL}#readme`;

/** Implements the `fileDialog` helper in the bootstrap module. */
function fileDialog(): DialogAdapter {
  return {
    /** Shows the open dialog. */
    showOpenDialog(window, options) {
      return dialog.showOpenDialog(window as Electron.BrowserWindow, options as OpenDialogOptions);
    },
    /** Shows the save dialog. */
    showSaveDialog(window, options) {
      return dialog.showSaveDialog(window as Electron.BrowserWindow, options as SaveDialogOptions);
    },
  };
}

/** Implements the `messageDialog` helper in the bootstrap module. */
function messageDialog(): DialogLike {
  return {
    /** Shows the message box. */
    showMessageBox(options) {
      return dialog.showMessageBox(options as MessageBoxOptions);
    },
    /** Shows the open dialog. */
    showOpenDialog(options) {
      return dialog.showOpenDialog(options as OpenDialogOptions);
    },
  };
}

/** Implements the `imageAdapter` helper in the bootstrap module. */
function imageAdapter(): NativeImageAdapter {
  return {
    /** Creates the from path. */
    createFromPath(file: string): NativeImageLike {
      return nativeImage.createFromPath(file) as unknown as NativeImageLike;
    },
  };
}

/** The per-user desktop settings store. */
function configStoreAt(userData: string, logger: DesktopLogger): ConfigStore {
  return new ConfigStore({ file: path.join(userData, "desktop.json"), logger });
}

/** Point Electron's per-user data root at an explicit folder before any path is read (isolated/test runs). */
function applyUserDataOverride(): void {
  const override = process.env.HX_UNBOUND_USER_DATA;
  if (!override) return;
  const resolved = path.resolve(override);
  fs.mkdirSync(resolved, { recursive: true });
  app.setPath("userData", resolved);
}

/** Creates the application. */
export function createApplication(): Application {
  applyUserDataOverride();
  const userData = app.getPath("userData");
  const logFilePath = path.join(userData, "logs", "desktop.log");
  const logger = new DesktopLogger({ file: logFilePath });
  const configStore = configStoreAt(userData, logger);
  return new Application({
    app,
    BrowserWindow,
    Menu,
    dialog: fileDialog(),
    messageDialog: messageDialog(),
    nativeImage: imageAdapter(),
    ipcMain,
    protocol,
    shell,
    paths: new PathResolver(),
    configStore,
    catalogRoot: path.join(userData, "catalog"),
    toneKey: new ToneKeyStore(),
    logger,
    preloadPath: path.join(__dirname, "..", "preload", "preload.js"),
    keyPreloadPath: path.join(__dirname, "..", "preload", "key-preload.js"),
    keyHtmlPath: path.join(app.getAppPath(), "src", "renderer", "key.html"),
    appName: APP_NAME,
    windowTitle: WINDOW_TITLE,
    docsUrl: DOCS_URL,
    projectUrl: PROJECT_URL,
    logFilePath,
    argv: process.argv,
    env: process.env,
  });
}
