// Starts the TypeScript demo host instead of the Python backend: find HX Edit's catalog, build the in-memory
// session and its local API. Gated by the caller so the default Python/live path stays unchanged.

import { existsSync } from "node:fs";
import type { App } from "electron";

import type { DemoHostOptions } from "../services/DemoHost";
import { createDemoTonePort } from "../services/DemoToneHost";
import { NamSidecarConverter } from "../services/NamConverterAdapter";
import { NamSidecarClient } from "../services/NamSidecarClient";
import { TS_DEMO_BOOT, createDemoHost } from "../services/DemoHost";
import type { DemoApiService } from "../services/DemoApiService";
import type { IConfigStore } from "../services/ConfigStore";
import type { ILogger } from "../services/DesktopLogger";
import type { IPathResolver } from "../services/PathResolver";
import type { IToneKeyStore } from "../services/ToneKeyStore";
import type { ToneBrowserOpener } from "../../domain/backend/tone3000";
import type { DialogLike } from "./BackendBootstrap";
import { ResourceSetup } from "./ResourceSetup";

export interface TsDemoBootstrapOptions {
  app: Pick<App, "isPackaged">;
  dialog: DialogLike;
  paths: IPathResolver;
  configStore: IConfigStore;
  logger: ILogger;
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  appName: string;
  liveError?: string;
  toneKey?: IToneKeyStore;
  openBrowser?: ToneBrowserOpener;
  createHost?: (options: DemoHostOptions) => Promise<{ api: DemoApiService }>;
}

export interface StartedTsDemo {
  api: DemoApiService;
  boot: typeof TS_DEMO_BOOT;
}

export class TsDemoBootstrap {
  constructor(private readonly options: TsDemoBootstrapOptions) {}

  async start(): Promise<StartedTsDemo> {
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
    this.options.logger.log(`ts demo resources: ${resources}`);
    this.options.logger.log(`ts demo renderer: ${rendererRoot}`);
    const namConverter = createNamConverter(this.options);
    const toneKey = this.options.toneKey;
    const openBrowser = this.options.openBrowser;
    const toneFactory: DemoHostOptions["toneFactory"] =
      toneKey && openBrowser
        ? (session) => createDemoTonePort(session, { keyStore: toneKey, openBrowser, namConverter })
        : undefined;
    const host = await (this.options.createHost ?? createDemoHost)({
      resources,
      rendererRoot,
      backendRoot,
      env: this.options.env,
      ...(this.options.liveError ? { liveError: this.options.liveError } : {}),
      namConverter,
      ...(toneFactory ? { toneFactory } : {}),
    });
    this.options.logger.log("ts demo ready: offline session");
    return { api: host.api, boot: TS_DEMO_BOOT };
  }
}

export function createNamConverter(options: TsDemoBootstrapOptions): NamSidecarConverter | undefined {
  const packaged = options.app.isPackaged;
  const converter = options.paths.namConverterScript({ packaged });
  const sidecar = options.paths.namSidecarScript({ packaged });
  if (!existsSync(converter) || !existsSync(sidecar)) return undefined;
  const cwd = packaged ? options.paths.backendRoot({ packaged }) : options.paths.repoRoot();
  const client = new NamSidecarClient({ command: sidecarCommand(options), script: sidecar, cwd });
  return new NamSidecarConverter({
    client,
    converter,
    sidecar,
    workspace: options.env.TMPDIR || options.env.TEMP || undefined,
  });
}

function sidecarCommand(options: TsDemoBootstrapOptions): string {
  const explicit = options.env.HX_EDIT_NAM_PYTHON || options.env.HX_EDIT_UNBOUND_PYTHON;
  if (explicit) return explicit;
  const runtime = options.paths.resolvePython({
    packaged: options.app.isPackaged,
    platform: options.platform,
    env: options.env,
  });
  return runtime.command ?? (options.platform === "win32" ? "python" : "python3");
}
