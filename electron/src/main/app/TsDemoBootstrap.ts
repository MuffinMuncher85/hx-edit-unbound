// Starts the TypeScript demo host: find HX Edit's catalog, build the in-memory session and its local API.

import { existsSync } from "node:fs";
import type { App } from "electron";

import type { DemoHostOptions } from "../services/DemoHost";
import { createDemoTonePort } from "../services/DemoToneHost";
import { NamSidecarConverter } from "../services/NamConverterAdapter";
import { NamSidecarClient } from "../services/NamSidecarClient";
import { TS_DEMO_BOOT, TS_LIVE_BOOT, createDemoHost } from "../services/DemoHost";
import { liveFixtureHost } from "./LiveFixture";
import type { DemoApiService } from "../services/DemoApiService";
import { PythonRuntimeLocator, type PythonRuntimeResolver } from "../services/PythonRuntimeLocator";
import type { IConfigStore } from "../services/ConfigStore";
import type { ILogger } from "../services/DesktopLogger";
import type { IPathResolver } from "../services/PathResolver";
import type { IToneKeyStore } from "../services/ToneKeyStore";
import type { ToneBrowserOpener } from "../../domain/backend/tone3000";

export interface TsDemoBootstrapOptions {
  app: Pick<App, "isPackaged">;
  paths: IPathResolver;
  configStore: IConfigStore;
  logger: ILogger;
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  appName: string;
  /** The managed snapshot resource root resolved by the catalog bootstrap before the session starts. */
  resources: string;
  liveError?: string;
  liveFixture?: boolean;
  toneKey?: IToneKeyStore;
  openBrowser?: ToneBrowserOpener;
  createHost?: (options: DemoHostOptions) => Promise<{ api: DemoApiService }>;
  pythonRuntime?: PythonRuntimeResolver;
}

export interface StartedTsDemo {
  api: DemoApiService;
  boot: { demo: boolean; live: boolean };
}

export class TsDemoBootstrap {
  /** Initializes the TsDemoBootstrap instance and its dependencies. */
  constructor(private readonly options: TsDemoBootstrapOptions) {}

  /** Implements the `start` operation. */
  async start(): Promise<StartedTsDemo> {
    const resources = this.options.resources;
    if (!resources) throw new Error("The managed catalog resource root is missing.");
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
      ...(this.options.liveFixture ? liveFixtureHost() : {}),
      namConverter,
      ...(toneFactory ? { toneFactory } : {}),
    });
    this.options.logger.log(this.options.liveFixture ? "ts live fixture ready" : "ts demo ready: offline session");
    return { api: host.api, boot: this.options.liveFixture ? TS_LIVE_BOOT : TS_DEMO_BOOT };
  }
}

/** Creates the NAM converter. */
export function createNamConverter(options: TsDemoBootstrapOptions): NamSidecarConverter | undefined {
  const packaged = options.app.isPackaged;
  const runtime = (
    options.pythonRuntime ??
    new PythonRuntimeLocator({
      packaged,
      platform: options.platform,
      env: options.env,
      root: options.paths.repoRoot(),
      backendRoot: options.paths.backendRoot({ packaged }),
      paths: options.paths,
    })
  ).resolve().runtime;
  if (!runtime || !existsSync(runtime.converter) || !existsSync(runtime.script)) return undefined;
  const client = new NamSidecarClient({
    command: runtime.command,
    script: runtime.script,
    cwd: runtime.cwd,
  });
  return new NamSidecarConverter({
    client,
    converter: runtime.converter,
    sidecar: runtime.script,
    workspace: options.env.TMPDIR || options.env.TEMP || undefined,
  });
}
