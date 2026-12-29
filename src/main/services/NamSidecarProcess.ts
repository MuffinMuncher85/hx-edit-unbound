// Child-process lifetime and stdout/stderr framing for the NAM sidecar.

import { spawn, type ChildProcess } from "node:child_process";

import {
  LineReader,
  NamSidecarError,
  KILL_GRACE_MS,
  LOG_TAIL,
  defaultScript,
  delay,
  type NamSidecarOptions,
  type NamSidecarSpawn,
} from "./NamSidecarProtocol";

interface NamSidecarProcessHandlers {
  nextId: (prefix: string) => string;
  onStdoutLine: (line: string) => void;
  onFatal: (error: NamSidecarError) => void;
}

export class NamSidecarProcess {
  private readonly command: string;
  private readonly args: string[];
  private readonly script: string;
  private readonly cwd: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly onStderr?: (line: string) => void;
  private readonly spawnProcess: NamSidecarSpawn;
  private readonly handlers: NamSidecarProcessHandlers;
  private readonly stderrTail: string[] = [];
  private child: ChildProcess | null = null;

  /** Initializes the NamSidecarProcess instance and its dependencies. */
  constructor(options: NamSidecarOptions, handlers: NamSidecarProcessHandlers) {
    this.command = options.command;
    this.args = options.args ?? [];
    this.script = options.script ?? defaultScript();
    this.cwd = options.cwd ?? process.cwd();
    this.env = { PYTHONIOENCODING: "utf-8", PYTHONUNBUFFERED: "1", ...process.env, ...options.env };
    this.onStderr = options.onStderr;
    this.spawnProcess = options.spawnProcess ?? ((command, args, settings) => spawn(command, args, settings));
    this.handlers = handlers;
  }

  /** Returns the current child value. */
  get currentChild(): ChildProcess | null {
    return this.child;
  }

  /** Ensures the child. */
  ensureChild(): ChildProcess {
    if (this.child) return this.child;
    const child = this.spawnProcess(this.command, [...this.args, this.script], {
      cwd: this.cwd,
      env: this.env,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.child = child;
    const stdout = new LineReader((line) => this.handlers.onStdoutLine(line));
    const stderr = new LineReader((line) => this.onStderrLine(line));
    child.stdout?.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr?.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.on("error", (error) => this.onChildError(child, error));
    child.on("close", (code, signal) => this.onChildClose(child, stdout, stderr, code, signal));
    return child;
  }

  /** Implements the `write` operation. */
  write(child: ChildProcess, message: object): void {
    const stdin = child.stdin;
    if (!stdin || stdin.destroyed || !stdin.writable) {
      throw new NamSidecarError("write_failed", "The NAM sidecar is not accepting requests.");
    }
    stdin.write(`${JSON.stringify(message)}\n`, "utf8");
  }

  /** Implements the `stop` operation. */
  async stop(): Promise<void> {
    const child = this.child;
    if (!child) return;
    const closed = this.waitForClose(child);
    try {
      this.write(child, { id: this.handlers.nextId("dispose"), method: "dispose", params: {} });
    } catch {
      // Its input is already closed.
    }
    try {
      child.stdin?.end();
    } catch {
      // Its stdin is already closed.
    }
    const timer = setTimeout(() => this.kill(child), KILL_GRACE_MS);
    try {
      await Promise.race([closed, delay(KILL_GRACE_MS * 2)]);
    } finally {
      clearTimeout(timer);
    }
    if (this.child === child) this.child = null;
  }

  /** Waits the for close. */
  private waitForClose(child: ChildProcess): Promise<void> {
    if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
    return new Promise((resolveClose) => child.once("close", () => resolveClose()));
  }

  /** Implements the `kill` helper in the NAM sidecar process module. */
  private kill(child: ChildProcess): void {
    try {
      child.kill("SIGKILL");
    } catch {
      // Already gone.
    }
  }

  /** Handles the child error event. */
  private onChildError(child: ChildProcess, error: Error): void {
    if (this.child !== child) return;
    this.child = null;
    this.handlers.onFatal(
      new NamSidecarError("spawn_failed", `Could not start the NAM sidecar (${this.command}): ${error.message}`),
    );
  }

  /** Handles the child close event. */
  private onChildClose(
    child: ChildProcess,
    stdout: LineReader,
    stderr: LineReader,
    code: number | null,
    signal: NodeJS.Signals | null,
  ): void {
    if (this.child !== child) return;
    stdout.flush();
    stderr.flush();
    this.child = null;
    const exit = code === null ? "unknown" : String(code);
    this.handlers.onFatal(
      new NamSidecarError(
        "sidecar_exited",
        `The NAM sidecar stopped (exit ${exit}${signal ? `, ${signal}` : ""}).${this.notes()}`,
      ),
    );
  }

  /** Handles the stderr line event. */
  private onStderrLine(line: string): void {
    this.stderrTail.push(line);
    if (this.stderrTail.length > LOG_TAIL) this.stderrTail.shift();
    try {
      this.onStderr?.(line);
    } catch {
      // Logging must not break the protocol.
    }
  }

  /** Implements the `notes` helper in the NAM sidecar process module. */
  private notes(): string {
    return this.stderrTail.length ? `\n${this.stderrTail.join("\n")}` : "";
  }
}
