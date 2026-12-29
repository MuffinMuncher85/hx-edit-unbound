// The Workbench's Python backend (workbench_demo.py) as a child process: it prints one ready line on stdout with the
// address it listens on, serves the API and HX Edit/art assets there, and stops when its stdin closes.

import { spawn, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";

export const READY_PREFIX = "HX_EDIT_UNBOUND_READY ";
// Floor look/send hands the USB link to its own window: the editor must quit first. The backend says so on stdout.
export const HANDOVER_LINE = "HX_EDIT_UNBOUND_FLOOR_HANDOVER";
const LOG_TAIL = 40;

export interface BootConfig {
  demo: boolean;
  live: boolean;
}

export interface BackendReady {
  url: string;
  port: number;
  boot?: BootConfig;
}

export interface BackendOptions {
  command: string;
  args: string[];
  cwd: string;
  env?: Record<string, string>;
}

export interface IBackendProcess {
  start(options?: { timeoutMs?: number }): Promise<BackendReady>;
  stop(options?: { graceMs?: number }): Promise<void>;
}

export interface LineSplitter {
  push(chunk: Buffer): void;
  flush(): void;
}

export function parseReadyLine(line: unknown): BackendReady | null {
  if (typeof line !== "string" || !line.startsWith(READY_PREFIX)) return null;
  let value: unknown;
  try {
    value = JSON.parse(line.slice(READY_PREFIX.length));
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const candidate = value as { url?: unknown; port?: unknown; boot?: unknown };
  if (typeof candidate.url !== "string" || typeof candidate.port !== "number" || !Number.isInteger(candidate.port)) {
    return null;
  }
  const ready: BackendReady = { url: candidate.url, port: candidate.port };
  if (candidate.boot && typeof candidate.boot === "object") {
    const boot = candidate.boot as { demo?: unknown; live?: unknown };
    ready.boot = { demo: boot.demo === true, live: boot.live === true };
  }
  return ready;
}

export function lineSplitter(onLine: (line: string) => void): LineSplitter {
  let buffer = "";
  return {
    push(chunk: Buffer): void {
      buffer += chunk.toString("utf8");
      let cut = buffer.indexOf("\n");
      while (cut >= 0) {
        const line = buffer.slice(0, cut).replace(/\r$/, "");
        buffer = buffer.slice(cut + 1);
        if (line) onLine(line);
        cut = buffer.indexOf("\n");
      }
    },
    flush(): void {
      const line = buffer.replace(/\r$/, "");
      buffer = "";
      if (line) onLine(line);
    },
  };
}

interface ChildIo {
  stdoutLines: LineSplitter;
  stderrLines: LineSplitter;
  notes: () => string;
  finish: (error: Error | null, value?: BackendReady) => void;
}

export class BackendProcessManager extends EventEmitter implements IBackendProcess {
  readonly command: string;
  readonly args: string[];
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  child: ChildProcess | null = null;
  url: string | null = null;
  port: number | null = null;
  stopped = false;

  constructor({ command, args, cwd, env = {} }: BackendOptions) {
    super();
    this.command = command;
    this.args = args;
    this.cwd = cwd;
    this.env = { ...process.env, ...env };
  }

  start({ timeoutMs = 90000 } = {}): Promise<BackendReady> {
    return new Promise((resolve, reject) => {
      const state = { settled: false, timer: null as NodeJS.Timeout | null };
      const stderrTail: string[] = [];
      const notes = () => (stderrTail.length ? "\n\n" + stderrTail.slice(-LOG_TAIL).join("\n") : "");
      const finish = (error: Error | null, value?: BackendReady): void => {
        if (state.settled) return;
        state.settled = true;
        if (state.timer) clearTimeout(state.timer);
        if (error) reject(error);
        else resolve(value as BackendReady);
      };
      const keep = (line: string): void => {
        stderrTail.push(line);
        if (stderrTail.length > LOG_TAIL) stderrTail.shift();
        this.emit("log", `backend: ${line}`);
      };
      const stdoutLines = lineSplitter((line) => this.onStdoutLine(line, keep, finish));
      const io: ChildIo = { stdoutLines, stderrLines: lineSplitter(keep), notes, finish };
      const child = this.spawnProcess(io);
      if (!child) return;
      this.child = child;
      this.attachChild(child, io);
      state.timer = setTimeout(() => {
        finish(
          new Error(`The Workbench backend did not start within ${Math.round(timeoutMs / 1000)} seconds.${notes()}`),
        );
        void this.stop();
      }, timeoutMs);
    });
  }

  stop({ graceMs = 2000 } = {}): Promise<void> {
    this.stopped = true;
    const child = this.child;
    if (!child) return Promise.resolve();
    return new Promise((resolve) => {
      let finished = false;
      let term: NodeJS.Timeout | null = null;
      let kill: NodeJS.Timeout | null = null;
      const finish = (): void => {
        if (finished) return;
        finished = true;
        if (term) clearTimeout(term);
        if (kill) clearTimeout(kill);
        resolve();
      };
      child.once("close", finish);
      try {
        child.stdin?.end();
      } catch {
        /* its stdin is already closed */
      }
      term = setTimeout(() => this.killChild(child, "SIGTERM"), graceMs);
      kill = setTimeout(() => {
        this.killChild(child, "SIGKILL");
        finish();
      }, graceMs * 3);
    });
  }

  private onStdoutLine(
    line: string,
    keep: (line: string) => void,
    finish: (error: Error | null, value?: BackendReady) => void,
  ): void {
    const ready = parseReadyLine(line);
    if (ready) {
      this.url = ready.url;
      this.port = ready.port;
      finish(null, ready);
    } else if (line === HANDOVER_LINE) {
      this.emit("handover");
    } else {
      keep(line);
    }
  }

  private spawnProcess(io: ChildIo): ChildProcess | null {
    try {
      return spawn(this.command, this.args, {
        cwd: this.cwd,
        env: this.env,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (error) {
      io.finish(new Error(`Could not start the Workbench backend (${this.command}): ${(error as Error).message}`));
      return null;
    }
  }

  private attachChild(child: ChildProcess, io: ChildIo): void {
    child.stdout?.on("data", (chunk: Buffer) => io.stdoutLines.push(chunk));
    child.stderr?.on("data", (chunk: Buffer) => io.stderrLines.push(chunk));
    child.on("error", (error) => {
      this.child = null;
      io.finish(new Error(`Could not start the Workbench backend (${this.command}): ${error.message}`));
    });
    child.on("close", (code, signal) => this.onClose(code, signal, io));
  }

  private onClose(code: number | null, signal: NodeJS.Signals | null, io: ChildIo): void {
    io.stdoutLines.flush();
    io.stderrLines.flush();
    const wasReady = this.url !== null;
    this.child = null;
    this.url = null;
    this.port = null;
    if (!wasReady) {
      io.finish(
        new Error(
          `The Workbench backend stopped before it was ready (exit ${code}${signal ? ", " + signal : ""}).${io.notes()}`,
        ),
      );
    } else if (!this.stopped) {
      this.emit("exit", code, signal);
    }
  }

  private killChild(child: ChildProcess, signal: NodeJS.Signals): void {
    try {
      child.kill(signal);
    } catch {
      /* already gone */
    }
  }
}
