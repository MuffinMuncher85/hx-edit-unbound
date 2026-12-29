// Shared NAM sidecar wire types, errors and newline-delimited JSON framing.

import type { ChildProcess } from "node:child_process";
import { resolve } from "node:path";

export const KILL_GRACE_MS = 2000;
export const LOG_TAIL = 20;

export interface NamSidecarSpawnOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdio: ["pipe", "pipe", "pipe"];
  windowsHide: boolean;
}

export type NamSidecarSpawn = (command: string, args: string[], options: NamSidecarSpawnOptions) => ChildProcess;

export interface NamSidecarOptions {
  // Executable that runs the sidecar script; override for a bundled Python or a test stub.
  command: string;
  args?: string[];
  script?: string;
  cwd?: string;
  env?: Record<string, string>;
  onStderr?: (line: string) => void;
  spawnProcess?: NamSidecarSpawn;
}

export interface NamPingResult {
  pong: boolean;
  protocol?: number;
  name?: string;
  [key: string]: unknown;
}

export class NamSidecarError extends Error {
  readonly code: string;

  /** Initializes the NamSidecarError instance and its dependencies. */
  constructor(code: string, message: string) {
    super(message);
    this.name = "NamSidecarError";
    this.code = code;
  }
}

export class LineReader {
  private buffer = "";

  /** Initializes the LineReader instance and its dependencies. */
  constructor(private readonly onLine: (line: string) => void) {}

  /** Implements the `push` helper in the NAM sidecar protocol module. */
  push(chunk: Buffer): void {
    this.buffer += chunk.toString("utf8");
    let cut = this.buffer.indexOf("\n");
    while (cut >= 0) {
      const line = this.buffer.slice(0, cut).replace(/\r$/, "");
      this.buffer = this.buffer.slice(cut + 1);
      if (line) this.onLine(line);
      cut = this.buffer.indexOf("\n");
    }
  }

  /** Implements the `flush` helper in the NAM sidecar protocol module. */
  flush(): void {
    const line = this.buffer.replace(/\r$/, "");
    this.buffer = "";
    if (line) this.onLine(line);
  }
}

/** Checks whether the value is a record. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Returns the message text. */
export function messageText(value: unknown, fallback: string): string {
  return typeof value === "string" && value ? value : fallback;
}

/** Implements the `defaultScript` helper in the NAM sidecar protocol module. */
export function defaultScript(): string {
  const root = typeof __dirname === "string" ? resolve(__dirname, "../../..") : process.cwd();
  return resolve(root, "sidecar", "nam", "server.py");
}

/** Implements the `delay` helper in the NAM sidecar protocol module. */
export function delay(ms: number): Promise<void> {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms));
}

/** Implements the `describe` operation. */
export function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
