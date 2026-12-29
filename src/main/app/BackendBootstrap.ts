// Finds HX Edit's catalog and the Python runtime, then starts workbench_demo.py and reports its ready/exit events.
// Extracted from the Application so startup policy is testable without a live Electron process.

import fs from "node:fs";
import path from "node:path";

import type { App } from "electron";

import type { BackendOptions, BackendProcessManager, BackendReady } from "../services/BackendProcessManager";
import type { IConfigStore } from "../services/ConfigStore";
import type { ILogger } from "../services/DesktopLogger";
import type { IPathResolver } from "../services/PathResolver";
import { ResourceSetup } from "./ResourceSetup";

export interface MessageDialogOptions {
  type: "info" | "error";
  title: string;
  message: string;
  detail: string;
  buttons: string[];
  defaultId?: number;
  cancelId?: number;
}

export interface DialogLike {
  showMessageBox(options: MessageDialogOptions): Promise<{ response: number }>;
  showOpenDialog(options: { title: string; properties: string[] }): Promise<{ canceled: boolean; filePaths: string[] }>;
}

export interface BackendBootstrapOptions {
  app: Pick<App, "isPackaged" | "getPath" | "getAppPath">;
  dialog: DialogLike;
  paths: IPathResolver;
  configStore: IConfigStore;
  logger: ILogger;
  appName: string;
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  relaunch: string;
  createBackend: (options: BackendOptions) => BackendProcessManager;
  isQuitting: () => boolean;
  onHandover: () => void;
  onExit: (code: number | null, signal: NodeJS.Signals | null) => void;
}

export interface StartedBackend {
  backend: BackendProcessManager;
  url: string;
  boot: unknown;
}

export class BackendBootstrap {
  private readonly options: BackendBootstrapOptions;

  constructor(options: BackendBootstrapOptions) {
    this.options = options;
  }

  async start(): Promise<StartedBackend> {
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
    const command = this.resolveRuntime();
    const root = this.options.paths.backendRoot({ packaged: this.options.app.isPackaged });
    const script = path.join(root, "src", "workbench_demo.py");
    if (!fs.existsSync(script)) throw new Error(`The Workbench backend is missing (${script}).`);
    this.logStartup(command.label, command.command, resources, root);
    const backend = this.createProcess(command.command, script, root, resources);
    return this.waitForReady(backend);
  }

  private resolveRuntime(): { command: string; label: string } {
    const runtime = this.options.paths.resolvePython({
      packaged: this.options.app.isPackaged,
      platform: this.options.platform,
    });
    if (!runtime.command) {
      throw new Error(
        "No Python runtime with msgpack and Pillow was found for the Workbench backend.\n\nLooked at:\n  " +
          runtime.tried.join("\n  ") +
          "\n\nBuild the app with scripts/bundle-backend.py (the bundled runtime), or install Python 3.10 or newer " +
          "and run: python3 -m pip install msgpack pillow",
      );
    }
    return { command: runtime.command, label: runtime.label ?? "unknown" };
  }

  private logStartup(label: string, command: string, resources: string, root: string): void {
    this.options.logger.log(`backend: ${command} (${label})`);
    this.options.logger.log(`resources: ${resources}`);
    this.options.logger.log(`backend root: ${root}`);
  }

  private createProcess(command: string, script: string, root: string, resources: string): BackendProcessManager {
    const app = this.options.app;
    const env: Record<string, string> = {
      HX_EDIT_UNBOUND_RENDERER: this.options.paths.rendererRoot({ packaged: app.isPackaged }),
      HX_EDIT_UNBOUND_RELAUNCH: this.options.relaunch,
    };
    if (this.options.platform === "darwin" && !this.options.env.LOCALAPPDATA) {
      env.LOCALAPPDATA = app.getPath("appData");
    }
    const backend = this.options.createBackend({
      command,
      args: ["-E", "-s", "-B", "-u", script, "--live", "--port", "0", "--resources", resources],
      cwd: root,
      env,
    });
    backend.on("log", (line) => this.options.logger.log(String(line)));
    backend.on("handover", () => {
      if (this.options.isQuitting()) return;
      this.options.logger.log("Floor handover: closing HX Edit Unbound to release the USB link");
      this.options.onHandover();
    });
    return backend;
  }

  private async waitForReady(backend: BackendProcessManager): Promise<StartedBackend> {
    const ready: BackendReady = await backend.start({ timeoutMs: 120000 });
    this.options.logger.log(`backend ready: ${ready.url}`);
    if (!ready.boot) throw new Error("The Workbench backend did not announce its boot config.");
    this.options.logger.log(`boot config: ${JSON.stringify(ready.boot)}`);
    backend.on("exit", (code: number | null, signal: NodeJS.Signals | null) => {
      this.options.logger.log(`backend exited (code ${code}, signal ${signal})`);
      if (!this.options.isQuitting()) this.options.onExit(code, signal);
    });
    return { backend, url: ready.url, boot: ready.boot };
  }
}
