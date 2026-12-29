// The Electron app: lifecycle, backend startup, protocol serving, IPC registration, windows and menus. It owns no UI
// logic; every service it calls is injected through the composition root.

import type { Event as ElectronEvent } from "electron";

import type { ApplicationOptions } from "./ApplicationOptions";
import { startApplicationSession } from "./ApplicationSession";
import { liveFixtureRequested } from "./LiveFixture";
import { applicationMenuActions } from "./ApplicationMenu";
import { MenuBuilder, type MenuActions } from "./MenuBuilder";
import { WindowManager } from "./WindowManager";
import { APP_ORIGIN, APP_SCHEME, AppProtocolService } from "../services/AppProtocolService";
import type { LiveSessionWorkerClient } from "../services/LiveSessionWorkerClient";
import type { DemoApiService } from "../services/DemoApiService";
import type { ILibraryDialogService, LibraryOptions } from "../services/LibraryDialogService";
import { LibraryDialogService } from "../services/LibraryDialogService";
import { LibraryIpcController } from "../ipc/LibraryIpcController";
import { IpcRouter } from "../ipc/IpcRouter";
import { PresetIpcController } from "../ipc/PresetIpcController";
import { SessionIpcController } from "../ipc/SessionIpcController";
import { ToneKeyIpcController } from "../ipc/ToneKeyIpcController";

export type { ApplicationOptions };

export class Application {
  private readonly options: ApplicationOptions;
  private readonly windowManager: WindowManager;
  private readonly router: IpcRouter;
  private readonly devTools: boolean;
  private localApi: DemoApiService | null = null;
  private liveClient: LiveSessionWorkerClient | null = null;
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
      if (!this.windowManager.getMainWindow() && this.localApi) this.createWorkbenchWindow();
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
    void closeLive().then(finished, finished);
  }

  private async onReady(): Promise<void> {
    this.options.app.setAboutPanelOptions({
      applicationName: this.options.appName,
      applicationVersion: this.options.app.getVersion(),
      version: `Electron ${process.versions.electron}`,
      credits: "The Workbench editor, in one app.",
    });
    try {
      await this.startSession();
    } catch (error) {
      await this.showFatal(error);
      return;
    }
    this.handleProtocol();
    this.registerIpc();
    this.createWorkbenchWindow();
    this.installMenu();
  }

  private async startSession(): Promise<void> {
    const liveFixture = liveFixtureRequested(this.options.app.isPackaged, this.options.env);
    const started = await startApplicationSession(this.options, liveFixture);
    this.localApi = started.localApi;
    this.liveClient = started.liveClient;
    this.bootConfig = started.bootConfig;
  }

  private handleProtocol(): void {
    if (!this.localApi) throw new Error("The Workbench session is not ready.");
    const service = new AppProtocolService({
      rendererRoot: this.options.paths.rendererPageRoot({ packaged: this.options.app.isPackaged }),
      bootConfig: this.bootConfig,
      localApi: this.localApi,
    });
    this.options.protocol.handle(APP_SCHEME, (request) => service.handle(request));
  }

  private registerIpc(): void {
    this.router.register(new LibraryIpcController(() => this.library));
    this.router.register(new PresetIpcController(() => this.library));
    this.router.register(new SessionIpcController({ getLocalApi: () => this.localApi }));
    this.router.register(new ToneKeyIpcController(this.options.toneKey));
  }

  private createWorkbenchWindow(): void {
    const window = this.windowManager.createWorkbenchWindow();
    const libraryOptions: LibraryOptions = {
      dialog: this.options.dialog,
      nativeImage: this.options.nativeImage,
      baseUrl: APP_ORIGIN,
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
    return applicationMenuActions({
      getLibrary: () => this.library,
      sendPageAction: (action) => this.windowManager.sendPageAction(action),
      openKeyWindow: () => this.windowManager.openKeyWindow(),
      sendMessages: (messages) => this.windowManager.sendMessages(messages),
      paths: this.options.paths,
      shell: this.options.shell,
      docsUrl: this.options.docsUrl,
      projectUrl: this.options.projectUrl,
    });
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
