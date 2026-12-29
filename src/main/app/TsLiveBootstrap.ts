// Starts the TypeScript live host: the USB session worker owns the Floor, and the local API is served in-process
// like the demo's. A failure to open the unit is reported to the caller, which falls back to the demo.

import type { App } from "electron";

import { DemoApiService } from "../services/DemoApiService";
import { TS_LIVE_BOOT } from "../services/DemoHost";
import { LiveSessionWorkerClient } from "../services/LiveSessionWorkerClient";
import type { IConfigStore } from "../services/ConfigStore";
import type { ILogger } from "../services/DesktopLogger";
import type { IPathResolver } from "../services/PathResolver";
import type { ToneBrowserOpener } from "../../domain/backend/tone3000";
import type { DialogLike } from "./DialogLike";
import { ResourceSetup } from "./ResourceSetup";

export { TS_LIVE_BOOT };

export interface TsLiveBootstrapOptions {
  app: Pick<App, "isPackaged">;
  dialog: DialogLike;
  paths: IPathResolver;
  configStore: IConfigStore;
  logger: ILogger;
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  appName: string;
  openBrowser?: ToneBrowserOpener;
  createClient?: () => LiveSessionWorkerClient;
}

export interface StartedTsLive {
  api: DemoApiService;
  boot: typeof TS_LIVE_BOOT;
  client: LiveSessionWorkerClient;
}

export class TsLiveBootstrap {
  /** Initializes the TsLiveBootstrap instance and its dependencies. */
  constructor(private readonly options: TsLiveBootstrapOptions) {}

  /** Implements the `start` operation. */
  async start(): Promise<StartedTsLive> {
    const config = this.options.configStore.load();
    const resources = await new ResourceSetup({
      appName: this.options.appName,
      platform: this.options.platform,
      env: this.options.env,
      paths: this.options.paths,
      configStore: this.options.configStore,
      dialog: this.options.dialog,
    }).resolve(config);
    if (!resources) throw new Error("Line 6 HX Edit 3.82 was not found. Install it and start HX Edit Unbound again.");
    const rendererRoot = this.options.paths.rendererRoot({ packaged: this.options.app.isPackaged });
    const backendRoot = this.options.paths.backendRoot({ packaged: this.options.app.isPackaged });
    this.options.logger.log(`ts live resources: ${resources}`);
    const client = (
      this.options.createClient ?? (() => new LiveSessionWorkerClient(undefined, this.options.openBrowser))
    )();
    try {
      await client.open({ resources, rendererRoot, backendRoot, env: this.options.env });
    } catch (error) {
      await client.close().catch(() => undefined);
      throw error;
    }
    const api = new DemoApiService({
      session: client,
      folders: client.folders,
      bootConfig: TS_LIVE_BOOT,
      /** Implements the `liveStatus` helper in the ts live bootstrap module. */
      liveStatus: () => client.deviceStatus(),
    });
    this.options.logger.log("ts live ready: USB session");
    return { api, boot: TS_LIVE_BOOT, client };
  }
}
