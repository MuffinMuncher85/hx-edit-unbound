// Chooses and starts the session host (the TypeScript live USB session or the TypeScript demo) for the Application.

import type { DemoApiService } from "../services/DemoApiService";
import type { LiveSessionWorkerClient } from "../services/LiveSessionWorkerClient";
import { UsbHardwareService } from "../services/UsbHardwareService";
import type { ApplicationOptions } from "./ApplicationOptions";
import type { CatalogStart } from "./CatalogBootstrap";
import { liveFixtureRequested } from "./LiveFixture";
import { chooseSessionMode } from "./SessionMode";
import { TsDemoBootstrap } from "./TsDemoBootstrap";
import { TsLiveBootstrap } from "./TsLiveBootstrap";

export interface StartedSession {
  localApi: DemoApiService;
  liveClient: LiveSessionWorkerClient | null;
  bootConfig: unknown;
}

export type SessionInput = Pick<
  ApplicationOptions,
  "app" | "messageDialog" | "paths" | "configStore" | "logger" | "env" | "appName" | "toneKey" | "shell"
>;

/** Returns the host options. */
function hostOptions(options: SessionInput, catalog: CatalogStart) {
  return {
    app: options.app,
    resources: catalog.resources,
    readiness: catalog.readiness,
    dialog: options.messageDialog,
    paths: options.paths,
    configStore: options.configStore,
    logger: options.logger,
    env: options.env,
    platform: process.platform,
    appName: options.appName,
    toneKey: options.toneKey,
    /** Opens the browser. */
    openBrowser: async (url: string): Promise<boolean> => {
      try {
        await options.shell.openExternal(url);
        return true;
      } catch {
        return false;
      }
    },
  };
}

/** Starts the ts demo. */
async function startTsDemo(
  options: SessionInput,
  catalog: CatalogStart,
  liveError?: string,
  liveFixture = false,
): Promise<StartedSession> {
  options.logger.log(liveFixture ? "ts live fixture: starting" : "ts demo: starting");
  const bootstrap = new TsDemoBootstrap({
    ...hostOptions(options, catalog),
    ...(liveError ? { liveError } : {}),
    ...(liveFixture ? { liveFixture: true } : {}),
  });
  const started = await bootstrap.start();
  options.logger.log(`boot config: ${JSON.stringify(started.boot)}`);
  return { localApi: started.api, liveClient: null, bootConfig: started.boot };
}

/** Starts the ts live. */
async function startTsLive(options: SessionInput, catalog: CatalogStart): Promise<StartedSession> {
  options.logger.log("ts live: starting");
  const bootstrap = new TsLiveBootstrap(hostOptions(options, catalog));
  const started = await bootstrap.start();
  options.logger.log(`boot config: ${JSON.stringify(started.boot)}`);
  return { localApi: started.api, liveClient: started.client, bootConfig: started.boot };
}

/** Starts the application session. */
export async function startApplicationSession(
  options: SessionInput,
  liveFixture = false,
  catalog: CatalogStart = { resources: "", snapshot: null, source: "legacy" },
): Promise<StartedSession> {
  if (liveFixture || liveFixtureRequested(options.app.isPackaged, options.env)) {
    options.logger.log("live fixture: enabled in this unpackaged run");
    return startTsDemo(options, catalog, undefined, true);
  }
  const detectors: UsbHardwareService[] = [];
  /** Detects the USB helix. */
  const detectUsbHelix = async (): Promise<unknown | null> => {
    const service = new UsbHardwareService();
    detectors.push(service);
    return service.detect();
  };
  try {
    const choice = await chooseSessionMode(options.env, detectUsbHelix);
    options.logger.log(`session mode: ${choice.mode} (${choice.reason})`);
    if (choice.mode === "ts-demo") return await startTsDemo(options, catalog);
    try {
      return await startTsLive(options, catalog);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      options.logger.log(`ts live unavailable: ${detail}`);
      return await startTsDemo(options, catalog, detail);
    }
  } finally {
    // Terminating the detection worker unloads the native `usb` addon while Electron's module cache still lists it
    // as loaded, so the live session's transfer worker can no longer require it. Keep the detector until startup ends.
    await Promise.all(detectors.map((service) => service.dispose()));
  }
}
