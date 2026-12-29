// Launches the pinned Floor tool as an argv-array child, forwards its JSON event lines and owns
// cooperative cancellation, deadlines and the final-event/exit-code interpretation.

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

import type { FloorToolEvent } from "../../../domain/backend/live/floor/types";

export type FloorToolAction = "send" | "look" | "status" | "plan";

export interface FloorToolRunOptions {
  action: FloorToolAction;
  command: string;
  script: string;
  storePath?: string;
  recordPath?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  cancelGraceMs?: number;
  onEvent?: (event: FloorToolEvent) => void;
  spawnProcess?: (command: string, args: string[], options: NodeJS.ProcessEnv) => ChildProcess;
}

export interface FloorToolResult {
  action: FloorToolAction;
  recordPath: string;
  events: FloorToolEvent[];
  lastEvent: FloorToolEvent | null;
  exitCode: number | null;
  diagnostics: string[];
  error: string | null;
  cancelled: boolean;
}

export interface FloorToolRun {
  result: Promise<FloorToolResult>;
  cancel(): void;
}

const TERMINAL = new Set(["done", "look", "status", "plan"]);
const TIMEOUTS: Record<FloorToolAction, number> = {
  status: 20_000,
  plan: 30_000,
  look: 120_000,
  send: 60 * 60 * 1000,
};

/** Implements the `argsFor` helper in the floor tool runner module. */
function argsFor(options: FloorToolRunOptions): string[] {
  const args = [options.script, options.action];
  if (options.action === "send" || options.action === "look" || options.action === "plan") {
    if (options.storePath) args.push("--input", options.storePath);
  }
  if (options.action === "send" || options.action === "look") {
    if (options.recordPath) args.push("--record", options.recordPath);
  }
  if (options.action === "status" && options.recordPath) {
    args.push("--record", options.recordPath);
    if (!existsSync(options.recordPath)) args.push("--full");
  }
  args.push("--json");
  return args;
}

/** Implements the `floorToolEnvironment` helper in the floor tool runner module. */
export function floorToolEnvironment(
  base: NodeJS.ProcessEnv,
  extra: { liveJson?: string | null; resources?: string | null } = {},
): NodeJS.ProcessEnv {
  return {
    ...base,
    PYTHONIOENCODING: "utf-8",
    ...(extra.liveJson ? { HX_LIVE_JSON: extra.liveJson } : {}),
    ...(extra.resources ? { HX_EDIT_RES: extra.resources } : {}),
  };
}

/** Runs the floor tool. */
export function runFloorTool(options: FloorToolRunOptions): FloorToolRun {
  return new ToolProcess(options).start();
}

class ToolProcess {
  private readonly events: FloorToolEvent[] = [];
  private readonly diagnostics: string[] = [];
  private readonly promise: Promise<FloorToolResult>;
  private resolve!: (result: FloorToolResult) => void;
  private child: ChildProcess | null = null;
  private lastEvent: FloorToolEvent | null = null;
  private exitCode: number | null = null;
  private error: string | null = null;
  private cancelled = false;
  private settled = false;
  private timeout: NodeJS.Timeout | undefined;
  private graceTimer: NodeJS.Timeout | undefined;
  private readonly recordPath: string;

  /** Initializes the ToolProcess instance and its dependencies. */
  constructor(private readonly options: FloorToolRunOptions) {
    this.recordPath = options.recordPath ?? "";
    this.promise = new Promise<FloorToolResult>((resolve) => {
      this.resolve = resolve;
    });
  }

  /** Implements the `start` operation. */
  start(): FloorToolRun {
    const spawnProcess =
      this.options.spawnProcess ??
      ((command: string, args: string[], env: NodeJS.ProcessEnv) =>
        spawn(command, args, { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true }));
    try {
      this.child = spawnProcess(this.options.command, argsFor(this.options), this.options.env ?? process.env);
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
      this.complete();
      return {
        result: this.promise,
        /** Cancels this Floor tool run. */
        cancel: () => this.cancel(),
      };
    }
    this.timeout = setTimeout(() => {
      this.error = this.error ?? `${this.options.action} timed out.`;
      this.cancel();
    }, this.options.timeoutMs ?? TIMEOUTS[this.options.action]);
    this.attach();
    return {
      result: this.promise,
      /** Cancels this Floor tool run. */
      cancel: () => this.cancel(),
    };
  }

  /** Implements the `attach` operation. */
  private attach(): void {
    const child = this.child;
    if (!child) return;
    if (child.stdout) {
      createInterface({ input: child.stdout, crlfDelay: Infinity }).on("line", (line) => this.accept(line));
    }
    if (child.stderr) {
      createInterface({ input: child.stderr, crlfDelay: Infinity }).on("line", (line) => this.diagnostics.push(line));
    }
    child.once("error", (failure) => {
      this.error = this.error ?? failure.message;
      this.complete();
    });
    child.once("close", (code) => {
      this.exitCode = code;
      this.noteEventError();
      if (!this.cancelled && !this.error && !(this.lastEvent && TERMINAL.has(this.lastEvent.event)) && code !== 0) {
        this.error = this.lastEvent?.message || this.diagnostics.at(-1) || `${this.options.action} failed.`;
      }
      this.complete();
    });
  }

  /** Implements the `accept` helper in the floor tool runner module. */
  private accept(line: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      this.diagnostics.push(line);
      return;
    }
    if (typeof parsed !== "object" || parsed === null || typeof (parsed as { event?: unknown }).event !== "string") {
      this.diagnostics.push(line);
      return;
    }
    const event = parsed as FloorToolEvent;
    this.events.push(event);
    this.lastEvent = event;
    this.options.onEvent?.(event);
  }

  /** Implements the `noteEventError` helper in the floor tool runner module. */
  private noteEventError(): void {
    if (!this.error && this.lastEvent?.event === "error") {
      this.error = this.lastEvent.message || `${this.options.action} failed.`;
    }
  }

  /** Implements the `cancel` operation. */
  private cancel(): void {
    if (this.settled || this.cancelled) return;
    this.cancelled = true;
    if (this.recordPath && (this.options.action === "send" || this.options.action === "look")) {
      try {
        writeFileSync(`${this.recordPath}.cancel`, "cancel\n");
      } catch {
        // The tool may already have finished and removed the record.
      }
    }
    this.graceTimer = setTimeout(() => {
      const child = this.child;
      if (child && child.exitCode === null && !child.killed) {
        try {
          child.kill();
        } catch {
          // The child is already gone.
        }
      }
    }, this.options.cancelGraceMs ?? 2000);
  }

  /** Implements the `complete` helper in the floor tool runner module. */
  private complete(): void {
    if (this.settled) return;
    this.settled = true;
    if (this.timeout) clearTimeout(this.timeout);
    if (this.graceTimer) clearTimeout(this.graceTimer);
    this.resolve({
      action: this.options.action,
      recordPath: this.recordPath,
      events: this.events,
      lastEvent: this.lastEvent,
      exitCode: this.exitCode,
      diagnostics: this.diagnostics,
      error: this.error,
      cancelled: this.cancelled,
    });
  }
}
