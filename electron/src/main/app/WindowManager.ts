// The Workbench window and the TONE3000 key window: creation, security guards, and the only two ways main sends
// messages into the page.

import type {
  App,
  BrowserWindow as ElectronBrowserWindow,
  BrowserWindowConstructorOptions,
  Shell,
  WebContents,
} from "electron";

import { APP_HOST, APP_SCHEME } from "../services/AppProtocolService";
import { IPC_CHANNELS } from "../../shared/ipc/channels";
import type { MenuAction } from "../../shared/ipc/contracts";
import type { ServerMessage } from "../../shared/protocol/messages";

export interface WindowManagerOptions {
  app: Pick<App, "getAppPath">;
  BrowserWindow: new (options: BrowserWindowConstructorOptions) => ElectronBrowserWindow;
  shell: Pick<Shell, "openExternal">;
  preloadPath: string;
  keyPreloadPath: string;
  keyHtmlPath: string;
  appOrigin: string;
  windowTitle: string;
  devTools: boolean;
  log?: (line: string) => void;
}

export class WindowManager {
  private mainWindow: ElectronBrowserWindow | null = null;
  private keyWindow: ElectronBrowserWindow | null = null;
  private readonly options: WindowManagerOptions;

  /** Initializes the WindowManager instance and its dependencies. */
  constructor(options: WindowManagerOptions) {
    this.options = options;
  }

  /** Returns the main window. */
  getMainWindow(): ElectronBrowserWindow | null {
    return this.mainWindow;
  }

  /** Returns the key window. */
  getKeyWindow(): ElectronBrowserWindow | null {
    return this.keyWindow;
  }

  /** Sends the messages. */
  sendMessages(messages: ServerMessage[]): ServerMessage[] {
    const window = this.mainWindow;
    if (window && !window.isDestroyed() && Array.isArray(messages) && messages.length) {
      window.webContents.send(IPC_CHANNELS.messages, messages);
    }
    return messages;
  }

  /** Sends the page action. */
  sendPageAction(action: MenuAction): Promise<void> {
    const window = this.mainWindow;
    if (window && !window.isDestroyed()) window.webContents.send(IPC_CHANNELS.action, action);
    return Promise.resolve();
  }

  /** Implements the `focusMain` helper in the window manager module. */
  focusMain(): void {
    const window = this.mainWindow;
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  }

  /** Creates the workbench window. */
  createWorkbenchWindow(): ElectronBrowserWindow {
    const window = new this.options.BrowserWindow({
      width: 1480,
      height: 940,
      minWidth: 1080,
      minHeight: 680,
      title: this.options.windowTitle,
      backgroundColor: "#0c0d10",
      show: false,
      webPreferences: {
        preload: this.options.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        spellcheck: false,
        devTools: this.options.devTools,
      },
    });
    this.mainWindow = window;
    window.on("page-title-updated", (event) => {
      event.preventDefault();
      window.setTitle(this.options.windowTitle);
    });
    window.once("ready-to-show", () => window.show());
    window.on("closed", () => {
      if (this.mainWindow === window) this.mainWindow = null;
    });
    this.guardContents(window.webContents);
    window.loadURL(`${this.options.appOrigin}/`).catch((error) => this.log(`load failed: ${error.message}`));
    return window;
  }

  /** Opens the key window. */
  openKeyWindow(): void {
    const existing = this.keyWindow;
    if (existing && !existing.isDestroyed()) {
      existing.focus();
      return;
    }
    const window = new this.options.BrowserWindow({
      width: 560,
      height: 340,
      parent: this.mainWindow ?? undefined,
      modal: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      title: "TONE3000 Publishable Key",
      backgroundColor: "#14161b",
      show: false,
      webPreferences: {
        preload: this.options.keyPreloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });
    this.keyWindow = window;
    window.once("ready-to-show", () => window.show());
    window.on("closed", () => {
      if (this.keyWindow === window) this.keyWindow = null;
    });
    window.loadFile(this.options.keyHtmlPath).catch((error) => this.log(`key window failed: ${error.message}`));
  }

  /** Implements the `log` helper in the window manager module. */
  private log(line: string): void {
    this.options.log?.(line);
  }

  /** Opens the external. */
  private openExternal(target: string): void {
    try {
      const url = new URL(target);
      if (url.protocol === "https:" || url.protocol === "http:") void this.options.shell.openExternal(url.href);
    } catch {
      // Not a web address.
    }
  }

  /** Checks whether the value is a local. */
  private isLocal(target: string): boolean {
    try {
      const url = new URL(target);
      return url.protocol === `${APP_SCHEME}:` && url.hostname === APP_HOST;
    } catch {
      return false;
    }
  }

  /** The window goes only to the local Workbench; other web addresses open in the player's browser. */
  private guardContents(contents: WebContents): void {
    contents.on("will-navigate", (event, target) => {
      if (this.isLocal(target)) return;
      event.preventDefault();
      this.openExternal(target);
    });
    contents.setWindowOpenHandler(({ url }) => {
      this.openExternal(url);
      return { action: "deny" };
    });
    contents.on("will-attach-webview", (event) => event.preventDefault());
    this.guardPermissions(contents);
  }

  /** Implements the `guardPermissions` helper in the window manager module. */
  private guardPermissions(contents: WebContents): void {
    const session = contents.session;
    /** Implements the `allowed` helper in the window manager module. */
    const allowed = (permission: string, target: string): boolean => permission === "media" && this.isLocal(target);
    session.setPermissionRequestHandler((_contents, permission, callback, details) => {
      callback(allowed(permission, (details as { requestingUrl?: string } | undefined)?.requestingUrl ?? ""));
    });
    session.setPermissionCheckHandler((_contents, permission, requestingOrigin, details) => {
      const target = requestingOrigin || (details as { requestingUrl?: string } | undefined)?.requestingUrl || "";
      return allowed(permission, target);
    });
    session.on("will-download", (event, item) => item.cancel());
  }
}
