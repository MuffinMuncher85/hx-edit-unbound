// The Electron adapters and paths the composition root hands to the Application.

import type {
  App,
  BrowserWindow as ElectronBrowserWindow,
  BrowserWindowConstructorOptions,
  IpcMain,
  Menu,
  MenuItemConstructorOptions,
  Protocol,
  Shell,
} from "electron";

import type { IConfigStore } from "../services/ConfigStore";
import type { ILogger } from "../services/DesktopLogger";
import type { DialogAdapter, NativeImageAdapter } from "../services/LibraryDialogService";
import type { IPathResolver } from "../services/PathResolver";
import type { IToneKeyStore } from "../services/ToneKeyStore";
import type { DialogLike } from "./DialogLike";

export interface ApplicationOptions {
  app: App;
  BrowserWindow: new (options: BrowserWindowConstructorOptions) => ElectronBrowserWindow;
  Menu: {
    buildFromTemplate(template: MenuItemConstructorOptions[]): Menu;
    setApplicationMenu(menu: Menu | null): void;
  };
  dialog: DialogAdapter;
  messageDialog: DialogLike;
  nativeImage: NativeImageAdapter;
  ipcMain: Pick<IpcMain, "handle">;
  protocol: Pick<Protocol, "registerSchemesAsPrivileged" | "handle">;
  shell: Pick<Shell, "openExternal" | "openPath">;
  paths: IPathResolver;
  configStore: IConfigStore;
  /** The per-user application-owned catalog folder (below Electron userData). */
  catalogRoot: string;
  toneKey: IToneKeyStore;
  logger: ILogger;
  preloadPath: string;
  keyPreloadPath: string;
  keyHtmlPath: string;
  appName: string;
  windowTitle: string;
  docsUrl: string;
  projectUrl: string;
  logFilePath: string;
  argv: string[];
  env: NodeJS.ProcessEnv;
}
