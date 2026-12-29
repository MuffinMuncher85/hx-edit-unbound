// The live session's training tools and optimization hub: readiness on this PC (nam_tools.view), the
// one-time download job over the NAM sidecar and the page's job status (library_backend.py).

import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

import type { INamProcessor, NamJobProgress } from "../../domain/backend/nam";
import { notice, sessionMessage } from "../../domain/backend/session/messages";
import type { ServerMessage } from "../../shared/protocol/messages";
import type { LiveLibraryService } from "./LiveLibraryService";
import { cancelledError, errorText, jobFields, type PendingJob } from "./LiveOptimizeShared";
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
  private readonly library: LiveLibraryService;
  private readonly processor?: INamProcessor;
  private readonly converterPath?: string;
  private readonly probe: NamToolsProbe;
  private readonly versions: LiveVersionJobs;
  private readonly listen: LiveListenService;
  private readonly statusProvider?: () => Record<string, unknown>;
  private readonly emitMessages?: (messages: ServerMessage[]) => void;
  private readonly now: () => number;
  private readonly jobs = new Set<Promise<void>>();
  private toolsJob: Record<string, unknown> | null = null;
  private toolsJobId = "";
  private toolsAsk: { n: number; do: string } | null = null;
  private pending: PendingJob | null = null;
  private counter = 0;
  private lastAsk = 0;
  private closed = false;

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
      ready: () => this.probe.view().ready,
      needTools: (doing, pending) => this.needTools(doing, pending),
      emit: (messages) => this.emitMessages?.(messages),
      notify: () => this.notifyStatus(),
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
      ready: () => this.probe.view().ready,
      needTools: (doing, pending) => this.needTools(doing, pending),
      emit: (messages) => this.emitMessages?.(messages),
      notify: () => this.notifyStatus(),
      track: (task) => this.track(task),
    });
  }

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
    if (doing === "toolsDownload") return this.toolsDownload();
    if (doing === "toolsCancel") return this.toolsCancel();
    if (doing === "toolsRemove") return this.toolsRemove();
    if (doing === "toolsDismiss") return this.toolsDismiss();
    return notice("That library action is not available.");
  }

  async settled(): Promise<void> {
    while (this.jobs.size) await Promise.all([...this.jobs]);
  }

  close(): void {
    this.closed = true;
    if (this.toolsJobId) this.processor?.cancel(this.toolsJobId);
    this.pending = null;
    this.toolsAsk = null;
    this.listen.close();
    this.versions.close();
  }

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

  private toolsDownload(): ServerMessage[] {
    if (this.toolsJob && this.toolsJob["running"] === true) return [];
    const processor = this.processor;
    const converter = this.converterPath;
    if (!processor || !converter) return notice("Training tools are not available in this live session yet.");
    if (!existsSync(converter)) {
      return notice("The bundled NAM converter is missing; the training tools cannot be installed.");
    }
    this.toolsAsk = null;
    this.toolsJob = { running: true, step: 0, steps: 0, text: "Starting the download" };
    const jobId = this.nextJobId("tools");
    this.toolsJobId = jobId;
    this.track(this.runTools(processor, converter, jobId));
    return [];
  }

  private async runTools(processor: INamProcessor, converter: string, jobId: string): Promise<void> {
    try {
      const result = await processor.toolsDownload(
        { converter },
        { jobId, onProgress: (progress) => this.onToolsProgress(progress) },
      );
      const failed = Boolean(result["error"] || result["cancelled"]);
      this.finishTools(result);
      if (failed) this.pending = null;
      else this.startPending();
    } catch (error) {
      this.pending = null;
      this.failTools(error);
    } finally {
      if (this.toolsJobId === jobId) this.toolsJobId = "";
    }
  }

  private onToolsProgress(progress: NamJobProgress): void {
    if (this.closed) return;
    const fields = jobFields(progress);
    const previous = this.toolsJob ?? {};
    const running =
      typeof fields["running"] === "boolean"
        ? fields["running"]
        : fields["done"] || fields["error"]
          ? false
          : previous["running"] !== false;
    this.toolsJob = { ...previous, ...fields, running };
    this.notifyStatus();
  }

  private finishTools(result: Record<string, unknown>): void {
    this.toolsJob = { ...(this.toolsJob ?? {}), ...result, running: false };
    this.notifyStatus();
    this.emitMessages?.(this.library.messages());
  }

  private failTools(error: unknown): void {
    const cancelled = cancelledError(error);
    const text = cancelled ? "Download cancelled." : errorText(error);
    this.toolsJob = {
      ...(this.toolsJob ?? {}),
      running: false,
      error: text,
      ...(cancelled ? { cancelled: true } : {}),
    };
    this.notifyStatus();
    this.emitMessages?.(this.library.messages());
  }

  private startPending(): void {
    const pending = this.pending;
    this.pending = null;
    if (!pending) return;
    const messages =
      pending.kind === "listen"
        ? this.listen.listenAction(pending.identity, pending.key)
        : pending.kind === "optimize"
          ? this.versions.optimizeAction(pending.identity, pending.key)
          : this.versions.lightAction(pending.identity, pending.spec);
    if (messages.length) this.emitMessages?.(messages);
  }

  private toolsCancel(): ServerMessage[] {
    if (this.toolsJobId) this.processor?.cancel(this.toolsJobId);
    return [];
  }

  private toolsRemove(): ServerMessage[] {
    try {
      this.probe.remove();
    } catch (error) {
      return notice(errorText(error));
    }
    this.toolsJob = null;
    this.toolsJobId = "";
    this.toolsAsk = null;
    return this.library.messages();
  }

  private toolsDismiss(): ServerMessage[] {
    this.toolsAsk = null;
    return [];
  }

  private nextJobId(prefix: string): string {
    this.counter += 1;
    return `${prefix}-${this.counter}`;
  }

  private track(task: Promise<void>): void {
    this.jobs.add(task);
    void task.finally(() => {
      this.jobs.delete(task);
    });
  }

  private notifyStatus(): void {
    if (this.closed || !this.statusProvider || !this.emitMessages) return;
    this.emitMessages([sessionMessage("status", this.statusProvider())]);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
