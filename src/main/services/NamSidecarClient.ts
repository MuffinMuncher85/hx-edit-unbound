// The NAM sidecar as a child process: newline-delimited JSON requests on stdin, answers and progress
// notifications on stdout. The client owns process lifetime and request correlation; no Electron imports.

import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import type {
  INamProcessor,
  NamConvertInput,
  NamConvertOutput,
  NamJobOptions,
  NamJobProgress,
  NamMeasureInput,
  NamMeasureOutput,
  NamOptimizeInput,
  NamOptimizeOutput,
  NamRenderInput,
  NamRenderOutput,
  NamToolsDownloadInput,
  NamToolsOutput,
} from '../../domain/backend/nam';

const KILL_GRACE_MS = 2000;
const LOG_TAIL = 20;

interface PendingRequest {
  resolve: (value: Record<string, unknown>) => void;
  reject: (error: Error) => void;
  jobId: string;
  onProgress?: (progress: NamJobProgress) => void;
}

export interface NamSidecarSpawnOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdio: ['pipe', 'pipe', 'pipe'];
  windowsHide: boolean;
}

export type NamSidecarSpawn = (
  command: string,
  args: string[],
  options: NamSidecarSpawnOptions,
) => ChildProcess;

export interface NamSidecarOptions {
  // Executable that runs the sidecar script; override for a bundled Python or a test stub.
  command?: string;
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

  constructor(code: string, message: string) {
    super(message);
    this.name = 'NamSidecarError';
    this.code = code;
  }
}

class LineReader {
  private buffer = '';

  constructor(private readonly onLine: (line: string) => void) {}

  push(chunk: Buffer): void {
    this.buffer += chunk.toString('utf8');
    let cut = this.buffer.indexOf('\n');
    while (cut >= 0) {
      const line = this.buffer.slice(0, cut).replace(/\r$/, '');
      this.buffer = this.buffer.slice(cut + 1);
      if (line) this.onLine(line);
      cut = this.buffer.indexOf('\n');
    }
  }

  flush(): void {
    const line = this.buffer.replace(/\r$/, '');
    this.buffer = '';
    if (line) this.onLine(line);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function messageText(value: unknown, fallback: string): string {
  return typeof value === 'string' && value ? value : fallback;
}

function defaultCommand(): string {
  return process.env.HX_EDIT_NAM_PYTHON || process.env.HX_EDIT_UNBOUND_PYTHON
    || (process.platform === 'win32' ? 'python' : 'python3');
}

function defaultScript(): string {
  const root = typeof __dirname === 'string' ? resolve(__dirname, '../../..') : process.cwd();
  return resolve(root, 'sidecar', 'nam', 'server.py');
}

function delay(ms: number): Promise<void> {
  return new Promise(resolveDelay => setTimeout(resolveDelay, ms));
}

export class NamSidecarClient implements INamProcessor {
  private readonly command: string;
  private readonly args: string[];
  private readonly script: string;
  private readonly cwd: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly onStderr?: (line: string) => void;
  private readonly spawnProcess: NamSidecarSpawn;
  private child: ChildProcess | null = null;
  private nextId = 0;
  private readonly pending = new Map<string, PendingRequest>();
  private readonly pendingByJob = new Map<string, PendingRequest>();
  private readonly stderrTail: string[] = [];
  private disposed = false;
  private disposePromise: Promise<void> | null = null;

  constructor(options: NamSidecarOptions = {}) {
    this.command = options.command ?? defaultCommand();
    this.args = options.args ?? [];
    this.script = options.script ?? defaultScript();
    this.cwd = options.cwd ?? process.cwd();
    this.env = { PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1', ...process.env, ...options.env };
    this.onStderr = options.onStderr;
    this.spawnProcess = options.spawnProcess
      ?? ((command, args, settings) => spawn(command, args, settings));
  }

  convert(input: NamConvertInput, options?: NamJobOptions): Promise<NamConvertOutput> {
    return this.call<NamConvertOutput>('convert', input, options);
  }

  optimize(input: NamOptimizeInput, options?: NamJobOptions): Promise<NamOptimizeOutput> {
    return this.call<NamOptimizeOutput>('optimize', input, options);
  }

  render(input: NamRenderInput, options?: NamJobOptions): Promise<NamRenderOutput> {
    return this.call<NamRenderOutput>('render', input, options);
  }

  measure(input: NamMeasureInput, options?: NamJobOptions): Promise<NamMeasureOutput> {
    return this.call<NamMeasureOutput>('measure', input, options);
  }

  toolsDownload(input: NamToolsDownloadInput, options?: NamJobOptions): Promise<NamToolsOutput> {
    return this.call<NamToolsOutput>('tools_download', input, options);
  }

  ping(): Promise<NamPingResult> {
    return this.call<NamPingResult>('ping', {});
  }

  cancel(jobId: string): void {
    if (this.disposed || !this.child) return;
    try {
      this.write(this.child, { id: this.nextIdValue('cancel'), method: 'cancel', params: { jobId } });
    } catch {
      // The job already finished or its pipe closed; either way there is nothing left to cancel.
    }
  }

  dispose(): Promise<void> {
    if (!this.disposePromise) this.disposePromise = this.stop();
    return this.disposePromise;
  }

  private async call<T extends object>(
    method: string,
    input: Record<string, unknown>,
    options?: NamJobOptions,
  ): Promise<T> {
    if (this.disposed) {
      return Promise.reject(new NamSidecarError('disposed', 'The NAM sidecar has been disposed.'));
    }
    const id = this.nextIdValue('nam');
    const jobId = options?.jobId ?? `job-${id}`;
    const child = this.ensureChild();
    const params = { ...input, jobId };
    return new Promise<T>((resolveCall, rejectCall) => {
      const request: PendingRequest = {
        jobId,
        onProgress: options?.onProgress,
        resolve: value => resolveCall(value as T),
        reject: rejectCall,
      };
      this.pending.set(id, request);
      this.pendingByJob.set(jobId, request);
      try {
        this.write(child, { id, method, params });
      } catch (error) {
        this.pending.delete(id);
        this.pendingByJob.delete(jobId);
        rejectCall(new NamSidecarError('write_failed', `Could not send ${method}: ${describe(error)}`));
      }
    });
  }

  private nextIdValue(prefix: string): string {
    this.nextId += 1;
    return `${prefix}-${this.nextId}`;
  }

  private ensureChild(): ChildProcess {
    if (this.child) return this.child;
    const child = this.spawnProcess(this.command, [...this.args, this.script], {
      cwd: this.cwd,
      env: this.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.child = child;
    const stdout = new LineReader(line => this.onStdoutLine(line));
    const stderr = new LineReader(line => this.onStderrLine(line));
    child.stdout?.on('data', (chunk: Buffer) => stdout.push(chunk));
    child.stderr?.on('data', (chunk: Buffer) => stderr.push(chunk));
    child.on('error', error => this.onChildError(child, error));
    child.on('close', (code, signal) => this.onChildClose(child, stdout, stderr, code, signal));
    return child;
  }

  private onStdoutLine(line: string): void {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      return;                         // library output is not protocol data; logs belong on stderr
    }
    if (!isRecord(value)) return;
    if (typeof value.method === 'string') {
      this.onNotification(value.method, value.params);
      return;
    }
    this.onResponse(value);
  }

  private onNotification(method: string, params: unknown): void {
    if (method !== 'progress' || !isRecord(params) || typeof params.jobId !== 'string') return;
    const request = this.pendingByJob.get(params.jobId);
    if (!request?.onProgress) return;
    const progress: NamJobProgress = { jobId: params.jobId };
    for (const [key, item] of Object.entries(params)) progress[key] = item;
    try {
      request.onProgress(progress);
    } catch {
      // A consumer callback must not break the response stream.
    }
  }

  private onResponse(message: Record<string, unknown>): void {
    if (typeof message.id !== 'string') return;
    const request = this.pending.get(message.id);
    if (!request) return;
    this.pending.delete(message.id);
    this.pendingByJob.delete(request.jobId);
    if (isRecord(message.error)) {
      const code = messageText(message.error.code, 'operation_failed');
      const detail = messageText(message.error.message, 'The NAM sidecar reported an error.');
      request.reject(new NamSidecarError(code, detail));
      return;
    }
    if (isRecord(message.result)) {
      request.resolve(message.result);
      return;
    }
    request.reject(new NamSidecarError('protocol_error', 'The NAM sidecar sent neither a result nor an error.'));
  }

  private onChildError(child: ChildProcess, error: Error): void {
    if (this.child !== child) return;
    this.child = null;
    this.failPending(new NamSidecarError(
      'spawn_failed',
      `Could not start the NAM sidecar (${this.command}): ${error.message}`,
    ));
  }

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
    const exit = code === null ? 'unknown' : String(code);
    this.failPending(new NamSidecarError(
      'sidecar_exited',
      `The NAM sidecar stopped (exit ${exit}${signal ? `, ${signal}` : ''}).${this.notes()}`,
    ));
  }

  private onStderrLine(line: string): void {
    this.stderrTail.push(line);
    if (this.stderrTail.length > LOG_TAIL) this.stderrTail.shift();
    try {
      this.onStderr?.(line);
    } catch {
      // Logging must not break the protocol.
    }
  }

  private notes(): string {
    return this.stderrTail.length ? `\n${this.stderrTail.join('\n')}` : '';
  }

  private write(child: ChildProcess, message: object): void {
    const stdin = child.stdin;
    if (!stdin || stdin.destroyed || !stdin.writable) {
      throw new NamSidecarError('write_failed', 'The NAM sidecar is not accepting requests.');
    }
    stdin.write(`${JSON.stringify(message)}\n`, 'utf8');
  }

  private failPending(error: NamSidecarError): void {
    const requests = [...this.pending.values()];
    this.pending.clear();
    this.pendingByJob.clear();
    for (const request of requests) request.reject(error);
  }

  private async stop(): Promise<void> {
    this.disposed = true;
    const child = this.child;
    this.failPending(new NamSidecarError('disposed', 'The NAM sidecar was disposed.'));
    if (!child) return;
    const closed = this.waitForClose(child);
    try {
      this.write(child, { id: this.nextIdValue('dispose'), method: 'dispose', params: {} });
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

  private waitForClose(child: ChildProcess): Promise<void> {
    if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
    return new Promise(resolveClose => child.once('close', () => resolveClose()));
  }

  private kill(child: ChildProcess): void {
    try {
      child.kill('SIGKILL');
    } catch {
      // Already gone.
    }
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
