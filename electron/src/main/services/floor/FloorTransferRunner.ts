// Runs one Floor tool transfer in the background, with the hardware lease held only for the tool and
// the fixed record/restart bookkeeping applied after it ends.

import type { ChildProcess } from "node:child_process";

import type { FloorToolEvent, FloorTransfer } from "../../../domain/backend/live/floor/types";
import { runFloorTool, type FloorToolAction, type FloorToolResult, type FloorToolRun } from "./FloorToolRunner";

export interface FloorLease {
  acquire(): Promise<void>;
  started?(): void;
  release(): Promise<void>;
}

export interface FloorTransferJob {
  action: FloorToolAction;
  command: string;
  script: string;
  storePath?: string;
  recordPath: string;
  env: NodeJS.ProcessEnv;
}

export interface FloorTransferRunnerOptions {
  lease?: FloorLease;
  spawnProcess?: (command: string, args: string[], env: NodeJS.ProcessEnv) => ChildProcess;
  onEvent?: (event: FloorToolEvent) => void;
  onFinished: (job: FloorTransferJob, result: FloorToolResult) => Promise<void>;
  onIdle: () => void;
  onError?: (message: string) => void;
}

/** Returns the failure result. */
function failureResult(job: FloorTransferJob, message: string): FloorToolResult {
  return {
    action: job.action,
    recordPath: job.recordPath,
    events: [],
    lastEvent: null,
    exitCode: null,
    diagnostics: [],
    error: message,
    cancelled: false,
  };
}

/** Returns the error text. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class FloorTransferRunner {
  private work: Promise<void> | null = null;
  private activeRun: FloorToolRun | null = null;
  private current: FloorTransfer | null = null;

  /** Initializes the FloorTransferRunner instance and its dependencies. */
  constructor(private readonly options: FloorTransferRunnerOptions) {}

  /** Returns the busy value. */
  get busy(): boolean {
    return this.work !== null;
  }

  /** Implements the `view` helper in the floor transfer runner module. */
  view(): FloorTransfer | null {
    return this.current ? { ...this.current } : null;
  }

  /** Implements the `start` operation. */
  start(job: FloorTransferJob): boolean {
    if (this.work) return false;
    this.current = { action: job.action, state: "preparing", recordPath: job.recordPath };
    this.work = this.run(job);
    return true;
  }

  /** Implements the `close` operation. */
  async close(): Promise<void> {
    if (this.current?.state === "running" || this.current?.state === "waiting-for-link") {
      this.current = { ...this.current, state: "cancelling" };
    }
    this.activeRun?.cancel();
    const work = this.work;
    if (work) await work.catch(() => undefined);
  }

  /** Implements the `observe` helper in the floor transfer runner module. */
  private observe(event: FloorToolEvent): void {
    if (!this.current) return;
    if (event.event === "progress") {
      this.current = { ...this.current, state: "running", progress: event };
      return;
    }
    if (event.event === "error") {
      this.current = { ...this.current, state: "error", error: event.message ?? "The Floor tool failed." };
      return;
    }
    if (event.event === "cancelled") this.current = { ...this.current, state: "cancelling" };
  }

  /** Implements the `run` operation. */
  private async run(job: FloorTransferJob): Promise<void> {
    const result = await this.execute(job);
    await this.settle(job, result);
  }

  /** Implements the `execute` operation. */
  private async execute(job: FloorTransferJob): Promise<FloorToolResult> {
    try {
      if (this.current) this.current = { ...this.current, state: "waiting-for-link" };
      await this.options.lease?.acquire();
      this.options.lease?.started?.();
      if (this.current) this.current = { ...this.current, state: "running" };
      const run = runFloorTool({
        action: job.action,
        command: job.command,
        script: job.script,
        ...(job.storePath ? { storePath: job.storePath } : {}),
        recordPath: job.recordPath,
        env: job.env,
        /** Handles the event event. */
        onEvent: (event) => {
          this.observe(event);
          this.options.onEvent?.(event);
        },
        ...(this.options.spawnProcess ? { spawnProcess: this.options.spawnProcess } : {}),
      });
      this.activeRun = run;
      return await run.result;
    } catch (error) {
      const message = errorText(error);
      this.options.onError?.(message);
      this.activeRun = null;
      return failureResult(job, message);
    }
  }

  /** Implements the `settle` helper in the floor transfer runner module. */
  private async settle(job: FloorTransferJob, result: FloorToolResult): Promise<void> {
    this.activeRun = null;
    if (this.current) this.current = { ...this.current, state: "resuming" };
    try {
      await this.options.lease?.release();
    } catch (error) {
      this.options.onError?.(errorText(error));
    }
    try {
      await this.options.onFinished(job, result);
    } catch (error) {
      this.options.onError?.(errorText(error));
    }
    if (this.current) {
      const error = result.cancelled ? "The Floor transfer was cancelled." : result.error;
      this.current = error ? { ...this.current, state: "error", error } : { ...this.current, state: "done" };
    }
    this.work = null;
    this.options.onIdle();
  }
}
