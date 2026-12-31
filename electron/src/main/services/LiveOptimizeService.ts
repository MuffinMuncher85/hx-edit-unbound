// The live session's training tools and optimization hub: readiness on this PC (nam_tools.view),
// the page's job status (library_backend.py) and the operation listeners.

import { dirname, join } from "node:path";

import type { INamProcessor } from "../../domain/backend/nam";
import { notice, sessionMessage } from "../../domain/backend/session/messages";
import type { ServerMessage } from "../../shared/protocol/messages";
import type { LiveLibraryService } from "./LiveLibraryService";
import type { PendingJob } from "./LiveOptimizeShared";
import { cancelTools, dismissTools, downloadTools, removeTools } from "./LiveOptimizeTools";
import { LiveListenService } from "./LiveListenService";
import type { ListenPlayer } from "./LiveListenPlayer";
import { NamToolsProbe } from "./NamToolsProbe";
import { LiveVersionJobs } from "./LiveVersionJobs";

export interface LiveOptimizeServiceOptions {
  library: LiveLibraryService;
  processor?: INamProcessor;
  converterPath?: string;
  requirementsPath?: string;
  env?: Record<string, string | undefined>;
  homeDir?: string;
  platform?: NodeJS.Platform;
  workspace?: string;
  status?: () => Record<string, unknown>;
  emit?: (messages: ServerMessage[]) => void;
  now?: () => number;
  player?: ListenPlayer;
}

export class LiveOptimizeService {
  readonly library: LiveLibraryService;
  readonly processor?: INamProcessor;
  readonly converterPath?: string;
  readonly probe: NamToolsProbe;
  readonly versions: LiveVersionJobs;
  readonly listen: LiveListenService;
  private readonly statusProvider?: () => Record<string, unknown>;
  readonly emitMessages?: (messages: ServerMessage[]) => void;
  private readonly now: () => number;
  private readonly jobs = new Set<Promise<void>>();
  toolsJob: Record<string, unknown> | null = null;
  toolsJobId = "";
  toolsAsk: { n: number; do: string } | null = null;
  pending: PendingJob | null = null;
  private counter = 0;
  private lastAsk = 0;
  closed = false;

  /** Initializes the LiveOptimizeService instance and its dependencies. */
  constructor(options: LiveOptimizeServiceOptions) {
    this.library = options.library;
    this.processor = options.processor;
    this.converterPath = options.converterPath;
    const workspace = options.workspace ?? join(dirname(options.library.repository.folder), "workbench");
    this.probe = new NamToolsProbe({
      ...(options.converterPath ? { converter: options.converterPath } : {}),
      ...(options.requirementsPath ? { requirementsPath: options.requirementsPath } : {}),
      ...(options.env ? { env: options.env } : {}),
      ...(options.homeDir ? { homeDir: options.homeDir } : {}),
      ...(options.platform ? { platform: options.platform } : {}),
    });
    this.statusProvider = options.status;
    this.emitMessages = options.emit;
    this.now = options.now ?? (() => Date.now() / 1000);
    this.versions = new LiveVersionJobs({
      library: options.library,
      ...(options.processor ? { processor: options.processor } : {}),
      ...(options.converterPath ? { converterPath: options.converterPath } : {}),
      workspace,
      /** Implements the `ready` helper in the live optimize service module. */
      ready: () => this.probe.view().ready,
      /** Implements the `needTools` helper in the live optimize service module. */
      needTools: (doing, pending) => this.needTools(doing, pending),
      /** Implements the `emit` helper in the live optimize service module. */
      emit: (messages) => this.emitMessages?.(messages),
      /** Implements the `notify` operation. */
      notify: () => this.notifyStatus(),
      /** Implements the `track` helper in the live optimize service module. */
      track: (task) => this.track(task),
    });
    this.listen = new LiveListenService({
      library: options.library,
      ...(options.processor ? { processor: options.processor } : {}),
      ...(options.converterPath ? { converterPath: options.converterPath } : {}),
      ...(options.env ? { env: options.env } : {}),
      ...(options.homeDir ? { homeDir: options.homeDir } : {}),
      ...(options.platform ? { platform: options.platform } : {}),
      ...(options.player ? { player: options.player } : {}),
      workspace,
      /** Implements the `ready` helper in the live optimize service module. */
      ready: () => this.probe.view().ready,
      /** Implements the `needTools` helper in the live optimize service module. */
      needTools: (doing, pending) => this.needTools(doing, pending),
      /** Implements the `emit` helper in the live optimize service module. */
      emit: (messages) => this.emitMessages?.(messages),
      /** Implements the `notify` operation. */
      notify: () => this.notifyStatus(),
      /** Implements the `track` helper in the live optimize service module. */
      track: (task) => this.track(task),
    });
  }

  /** Implements the `statusFields` helper in the live optimize service module. */
  statusFields(): Record<string, unknown> {
    const available = this.processor !== undefined && this.converterPath !== undefined;
    const view = this.probe.view();
    return {
      can_train: available,
      can_optimize: available,
      ...this.versions.statusFields(),
      ...this.listen.statusFields(),
      tools: {
        ...view,
        available,
        ready: available && view.ready,
        ...(this.toolsJob ?? {}),
        ...(this.toolsAsk ? { ask: { ...this.toolsAsk } } : {}),
      },
    };
  }

  /** Implements the `handle` operation. */
  handle(value: unknown): ServerMessage[] | Promise<ServerMessage[]> {
    if (!isRecord(value)) return notice("Invalid library action.");
    const doing = typeof value.do === "string" ? value.do : "";
    if (doing === "optimize") return this.versions.optimizeAction(value.arg, value.key);
    if (doing === "light") return this.versions.lightAction(value.arg, value.key);
    if (doing === "listen") return this.listen.listenAction(value.arg, value.key);
    if (doing === "listenStop") return this.listen.stop();
    if (doing === "optimizeCancel" || doing === "lightCancel") {
      this.versions.cancel(doing === "optimizeCancel" ? "optimize" : "light");
      return [];
    }
    if (doing === "toolsDownload") return downloadTools(this);
    if (doing === "toolsCancel") return cancelTools(this);
    if (doing === "toolsRemove") return removeTools(this);
    if (doing === "toolsDismiss") return dismissTools(this);
    return notice("That library action is not available.");
  }

  /** Checks whether the value is a busy. */
  isBusy(): boolean {
    return this.jobs.size > 0 || this.toolsJob !== null || this.versions.isBusy() || this.listen.isBusy();
  }

  /** Implements the `settled` helper in the live optimize service module. */
  async settled(): Promise<void> {
    while (this.jobs.size) await Promise.all([...this.jobs]);
  }

  /** Implements the `close` operation. */
  close(): void {
    this.closed = true;
    if (this.toolsJobId) this.processor?.cancel(this.toolsJobId);
    this.pending = null;
    this.toolsAsk = null;
    this.listen.close();
    this.versions.close();
  }

  /** Implements the `needTools` helper in the live optimize service module. */
  private needTools(doing: "optimize" | "light" | "listen", pending: PendingJob): ServerMessage[] {
    const n = Math.max(Math.floor(this.now()), this.lastAsk + 1);
    this.lastAsk = n;
    this.toolsAsk = { n, do: doing };
    this.pending = pending;
    const text =
      doing === "listen"
        ? "Training tools are needed for Hear. Download them to continue."
        : "Training tools are needed first. Download them to continue.";
    return notice(text);
  }

  /** Implements the `nextJobId` helper in the live optimize service module. */
  nextJobId(prefix: string): string {
    this.counter += 1;
    return `${prefix}-${this.counter}`;
  }

  /** Implements the `track` helper in the live optimize service module. */
  track(task: Promise<void>): void {
    this.jobs.add(task);
    void task.finally(() => {
      this.jobs.delete(task);
    });
  }

  /** Notifies the status. */
  notifyStatus(): void {
    if (this.closed || !this.statusProvider || !this.emitMessages) return;
    this.emitMessages([sessionMessage("status", this.statusProvider())]);
  }
}

/** Checks whether the value is a record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
