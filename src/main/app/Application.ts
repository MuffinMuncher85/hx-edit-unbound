// The Electron app: lifecycle, backend startup, protocol serving, IPC registration, windows and menus. It owns no UI
// logic; every service it calls is injected through the composition root.

import type {
  App,
  BrowserWindow as ElectronBrowserWindow,
  BrowserWindowConstructorOptions,
  Event as ElectronEvent,
  IpcMain,
  Menu,
  MenuItemConstructorOptions,
  Protocol,
  Shell,
} from "electron";

import type { MenuActions } from "./MenuBuilder";
import { MenuBuilder } from "./MenuBuilder";
import { openWebExternal, revealDataFolder } from "./ApplicationShell";
import { BackendBootstrap } from "./BackendBootstrap";
import type { DialogLike } from "./BackendBootstrap";
import { TsDemoBootstrap } from "./TsDemoBootstrap";
import { TsLiveBootstrap } from "./TsLiveBootstrap";
import { chooseSessionMode } from "./SessionMode";
import { WindowManager } from "./WindowManager";
import { APP_ORIGIN, APP_SCHEME, AppProtocolService } from "../services/AppProtocolService";
import type { BackendProcessManager } from "../services/BackendProcessManager";
import { BackendProcessManager as BackendManager } from "../services/BackendProcessManager";
import { UsbHardwareService } from "../services/UsbHardwareService";
import type { LiveSessionWorkerClient } from "../services/LiveSessionWorkerClient";
import type { DemoApiService } from "../services/DemoApiService";
import type { IConfigStore } from "../services/ConfigStore";
import type { ILogger } from "../services/DesktopLogger";
import type {
  DialogAdapter,
  ILibraryDialogService,
  LibraryOptions,
  NativeImageAdapter,
} from "../services/LibraryDialogService";
import { LibraryDialogService } from "../services/LibraryDialogService";
import { notice } from "../services/libraryFiles";
import type { IPathResolver } from "../services/PathResolver";
import type { IToneKeyStore } from "../services/ToneKeyStore";
import { LibraryIpcController } from "../ipc/LibraryIpcController";
import { IpcRouter } from "../ipc/IpcRouter";
import { PresetIpcController } from "../ipc/PresetIpcController";
import { SessionIpcController } from "../ipc/SessionIpcController";
import { ToneKeyIpcController } from "../ipc/ToneKeyIpcController";
import type { ServerMessage } from "../../shared/protocol/messages";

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
  netFetch: (url: string, init?: RequestInit) => Promise<Response>;
  paths: IPathResolver;
  configStore: IConfigStore;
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
  createBackend?: (options: ConstructorParameters<typeof BackendManager>[0]) => BackendProcessManager;
}

export class Application {
  private readonly options: ApplicationOptions;
  private readonly windowManager: WindowManager;
  private readonly router: IpcRouter;
  private readonly devTools: boolean;
  private backend: BackendProcessManager | null = null;
  private localApi: DemoApiService | null = null;
  private liveClient: LiveSessionWorkerClient | null = null;
  private backendUrl: string | null = null;
  private bootConfig: unknown = null;
  private library: ILibraryDialogService | null = null;
  private quitting = false;
  private stopping = false;

  constructor(options: ApplicationOptions) {
    this.options = options;
    this.devTools = this.resolveDevTools();
    this.windowManager = new WindowManager({
      app: options.app,
      BrowserWindow: options.BrowserWindow,
      shell: options.shell,
      preloadPath: options.preloadPath,
      keyPreloadPath: options.keyPreloadPath,
      keyHtmlPath: options.keyHtmlPath,
      appOrigin: APP_ORIGIN,
      windowTitle: options.windowTitle,
      devTools: this.devTools,
      log: (line) => this.log(line),
    });
    this.router = new IpcRouter({
      ipcMain: options.ipcMain,
      getMainWindow: () => this.windowManager.getMainWindow(),
      getKeyWindow: () => this.windowManager.getKeyWindow(),
    });
  }

  start(): void {
    this.options.protocol.registerSchemesAsPrivileged([
      {
        scheme: APP_SCHEME,
        privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
      },
    ]);
    const gotLock = this.options.app.requestSingleInstanceLock();
    if (!gotLock) {
      this.options.app.quit();
      return;
    }
    this.registerAppEvents();
    this.options.app
      .whenReady()
      .then(() => this.onReady())
      .catch((error) => this.showFatal(error));
  }

  private registerAppEvents(): void {
    const app = this.options.app;
    app.on("second-instance", () => this.windowManager.focusMain());
    app.on("window-all-closed", () => app.quit());
    app.on("before-quit", (event) => this.onBeforeQuit(event));
    app.on("activate", () => {
      if (!this.windowManager.getMainWindow() && (this.backendUrl || this.localApi)) this.createWorkbenchWindow();
    });
  }

  private onBeforeQuit(event: ElectronEvent): void {
    this.quitting = true;
    if (this.stopping) return;
    this.stopping = true;
    event.preventDefault();
    const finished = (): void => this.options.app.quit();
    const closeLive = (): Promise<void> => {
      const client = this.liveClient;
      this.liveClient = null;
      return client ? client.close() : Promise.resolve();
    };
    const closeThenQuit = (): void => {
      void closeLive().then(finished, finished);
    };
    if (this.backend) void this.backend.stop().then(closeThenQuit, closeThenQuit);
    else closeThenQuit();
  }

  private async onReady(): Promise<void> {
    this.options.app.setAboutPanelOptions({
      applicationName: this.options.appName,
      applicationVersion: this.options.app.getVersion(),
      version: `Electron ${process.versions.electron}`,
      credits: "The Workbench editor, in one app.",
    });
    try {
      await this.startBackend();
    } catch (error) {
      await this.showFatal(error);
      return;
    }
    this.handleProtocol();
    this.registerIpc();
    this.createWorkbenchWindow();
    this.installMenu();
  }

  private async startBackend(): Promise<void> {
    const choice = await chooseSessionMode(this.options.env, () => this.detectUsbHelix());
    this.options.logger.log(`session mode: ${choice.mode} (${choice.reason})`);
    if (choice.mode === "ts-demo") {
      await this.startTsDemo();
      return;
    }
    if (choice.mode === "live") {
      try {
        await this.startTsLive();
        return;
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        this.log(`ts live unavailable: ${detail}`);
        await this.startTsDemo(detail);
        return;
      }
    }
    const bootstrap = new BackendBootstrap({
      app: this.options.app,
      dialog: this.options.messageDialog,
      paths: this.options.paths,
      configStore: this.options.configStore,
      logger: this.options.logger,
      appName: this.options.appName,
      platform: process.platform,
      env: this.options.env,
      relaunch: JSON.stringify(
        this.options.app.isPackaged ? [process.execPath] : [process.execPath, this.options.app.getAppPath()],
      ),
      createBackend: (options) => (this.options.createBackend ?? ((value) => new BackendManager(value)))(options),
      isQuitting: () => this.quitting,
      onHandover: () => this.options.app.quit(),
      onExit: (code, signal) => {
        void this.onBackendExit(code, signal);
      },
    });
    const started = await bootstrap.start();
    this.backend = started.backend;
    this.backendUrl = started.url;
    this.bootConfig = started.boot;
  }

  private async startTsDemo(liveError?: string): Promise<void> {
    this.log("ts demo: starting");
    const bootstrap = new TsDemoBootstrap({
      ...this.hostOptions(),
      ...(liveError ? { liveError } : {}),
    });
    const started = await bootstrap.start();
    this.localApi = started.api;
    this.liveClient = null;
    this.bootConfig = started.boot;
    this.log(`boot config: ${JSON.stringify(started.boot)}`);
  }

  private async startTsLive(): Promise<void> {
    this.log("ts live: starting");
    const bootstrap = new TsLiveBootstrap(this.hostOptions());
    const started = await bootstrap.start();
    this.localApi = started.api;
    this.liveClient = started.client;
    this.bootConfig = started.boot;
    this.log(`boot config: ${JSON.stringify(started.boot)}`);
  }

  private hostOptions() {
    return {
      app: this.options.app,
      dialog: this.options.messageDialog,
      paths: this.options.paths,
      configStore: this.options.configStore,
      logger: this.options.logger,
      env: this.options.env,
      platform: process.platform,
      appName: this.options.appName,
      toneKey: this.options.toneKey,
      openBrowser: async (url: string): Promise<boolean> => {
        try {
          await this.options.shell.openExternal(url);
          return true;
        } catch {
          return false;
        }
      },
    };
  }

  private async detectUsbHelix(): Promise<unknown | null> {
    const service = new UsbHardwareService();
    try {
      return await service.detect();
    } finally {
      await service.dispose();
    }
  }

  private async onBackendExit(code: number | null, signal: NodeJS.Signals | null): Promise<void> {
    await this.options.messageDialog.showMessageBox({
      type: "error",
      title: this.options.appName,
      message: "The Workbench stopped",
      detail: `Its local server exited (code ${code}${signal ? `, ${signal}` : ""}). Details are in ${this.options.logFilePath}.`,
      buttons: ["Quit"],
    });
    this.quitting = true;
    this.options.app.quit();
  }

  private handleProtocol(): void {
    const service = new AppProtocolService({
      rendererRoot: this.options.paths.rendererPageRoot({ packaged: this.options.app.isPackaged }),
      backendUrl: this.backendUrl ?? "",
      bootConfig: this.bootConfig,
      ...(this.localApi ? { localApi: this.localApi } : {}),
      fetchImpl: this.options.netFetch,
    });
    this.options.protocol.handle(APP_SCHEME, (request) => service.handle(request));
  }

  private registerIpc(): void {
    this.router.register(new LibraryIpcController(() => this.library));
    this.router.register(new PresetIpcController(() => this.library));
    this.router.register(
      new SessionIpcController({
        getLocalApi: () => this.localApi,
        getBackendUrl: () => this.backendUrl,
        fetchImpl: this.options.netFetch,
      }),
    );
    this.router.register(new ToneKeyIpcController(this.options.toneKey));
  }

  private createWorkbenchWindow(): void {
    const window = this.windowManager.createWorkbenchWindow();
    const libraryOptions: LibraryOptions = {
      dialog: this.options.dialog,
      nativeImage: this.options.nativeImage,
      baseUrl: this.localApi ? APP_ORIGIN : (this.backendUrl ?? ""),
      window,
    };
    if (this.localApi) libraryOptions.fetchImpl = this.demoFetch(this.localApi);
    this.library = new LibraryDialogService(libraryOptions);
  }

  private demoFetch(api: DemoApiService): typeof fetch {
    return (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      return api.handle(new Request(url, init));
    };
  }

  private installMenu(): void {
    const builder = new MenuBuilder({
      actions: this.menuActions(),
      isMac: process.platform === "darwin",
      devTools: this.devTools,
      appName: this.options.appName,
    });
    this.options.Menu.setApplicationMenu(this.options.Menu.buildFromTemplate(builder.build()));
  }

  private menuActions(): MenuActions {
    const library = (): ILibraryDialogService => {
      if (!this.library) throw new Error("The library is not ready.");
      return this.library;
    };
    return {
      importNam: () => this.tool(() => library().choose({ kind: "nam" })),
      importNamFolder: () => this.tool(() => library().choose({ kind: "namFolder" })),
      openNative: () => this.tool(() => library().openNative()),
      importJson: () => this.tool(() => library().importJson()),
      exportPreset: () => this.tool(() => library().exportPreset()),
      exportHls: () => this.tool(() => library().exportHls()),
      tuner: () => this.windowManager.sendPageAction("tuner"),
      toneKey: () => this.windowManager.openKeyWindow(),
      revealData: () => revealDataFolder(this.options.paths, this.options.shell),
      nextPreset: () => this.windowManager.sendPageAction("nextPreset"),
      reloadFloor: () => this.windowManager.sendPageAction("reloadFloor"),
      openDocs: () => openWebExternal(this.options.shell, this.options.docsUrl),
      openProject: () => openWebExternal(this.options.shell, this.options.projectUrl),
    };
  }

  private tool(work: () => Promise<ServerMessage[]>): Promise<ServerMessage[]> {
    return Promise.resolve()
      .then(work)
      .then((messages) => this.windowManager.sendMessages(messages))
      .catch((error) => this.windowManager.sendMessages(notice((error as Error).message)));
  }

  private async showFatal(error: unknown): Promise<void> {
    const detail = String((error as Error | undefined)?.message ?? error);
    this.log(`fatal: ${detail}`);
    try {
      await this.options.messageDialog.showMessageBox({
        type: "error",
        title: this.options.appName,
        message: "HX Edit Unbound could not start",
        detail: `${detail}\n\nDetails are in ${this.options.logFilePath}.`,
        buttons: ["Quit"],
      });
    } catch {
      // No display to ask on.
    }
    this.quitting = true;
    this.options.app.quit();
  }

  private resolveDevTools(): boolean {
    return (
      !this.options.app.isPackaged ||
      this.options.argv.includes("--devtools") ||
      this.options.env.HX_EDIT_UNBOUND_DEVTOOLS === "1"
    );
  }

  private log(line: string): void {
    this.options.logger.log(line);
  }
}
