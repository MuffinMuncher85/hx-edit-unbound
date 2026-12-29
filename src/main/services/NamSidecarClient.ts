// The NAM sidecar as a child process: newline-delimited JSON requests on stdin, answers and progress
// notifications on stdout. The client owns request correlation; process lifetime lives in NamSidecarProcess.

import type {
  INamProcessor,
  NamConvertInput,
  NamConvertOutput,
  NamJobOptions,
  NamJobProgress,
  NamLevelReadyInput,
  NamLevelReadyOutput,
  NamLevelRecordInput,
  NamLevelRecordOutput,
  NamMeasureInput,
  NamMeasureOutput,
  NamOptimizeInput,
  NamOptimizeOutput,
  NamRenderInput,
  NamRenderOutput,
  NamToolsDownloadInput,
  NamToolsOutput,
} from "../../domain/backend/nam";
import {
  NamSidecarError,
  describe,
  isRecord,
  messageText,
  type NamPingResult,
  type NamSidecarOptions,
} from "./NamSidecarProtocol";
import { NamSidecarProcess } from "./NamSidecarProcess";

export { NamSidecarError } from "./NamSidecarProtocol";
export type { NamPingResult, NamSidecarOptions, NamSidecarSpawn, NamSidecarSpawnOptions } from "./NamSidecarProtocol";

interface PendingRequest {
  resolve: (value: Record<string, unknown>) => void;
  reject: (error: Error) => void;
  jobId: string;
  onProgress?: (progress: NamJobProgress) => void;
}

export class NamSidecarClient implements INamProcessor {
  private readonly process: NamSidecarProcess;
  private nextId = 0;
  private readonly pending = new Map<string, PendingRequest>();
  private readonly pendingByJob = new Map<string, PendingRequest>();
  private disposed = false;
  private disposePromise: Promise<void> | null = null;

  constructor(options: NamSidecarOptions) {
    this.process = new NamSidecarProcess(options, {
      nextId: (prefix) => this.nextIdValue(prefix),
      onStdoutLine: (line) => this.onStdoutLine(line),
      onFatal: (error) => this.failPending(error),
    });
  }

  convert(input: NamConvertInput, options?: NamJobOptions): Promise<NamConvertOutput> {
    return this.call<NamConvertOutput>("convert", input, options);
  }

  optimize(input: NamOptimizeInput, options?: NamJobOptions): Promise<NamOptimizeOutput> {
    return this.call<NamOptimizeOutput>("optimize", input, options);
  }

  render(input: NamRenderInput, options?: NamJobOptions): Promise<NamRenderOutput> {
    return this.call<NamRenderOutput>("render", input, options);
  }

  measure(input: NamMeasureInput, options?: NamJobOptions): Promise<NamMeasureOutput> {
    return this.call<NamMeasureOutput>("measure", input, options);
  }

  levelReady(input: NamLevelReadyInput = {}, options?: NamJobOptions): Promise<NamLevelReadyOutput> {
    return this.call<NamLevelReadyOutput>("level_ready", input, options);
  }

  levelRecord(input: NamLevelRecordInput, options?: NamJobOptions): Promise<NamLevelRecordOutput> {
    return this.call<NamLevelRecordOutput>("level_record", input, options);
  }

  toolsDownload(input: NamToolsDownloadInput, options?: NamJobOptions): Promise<NamToolsOutput> {
    return this.call<NamToolsOutput>("tools_download", input, options);
  }

  ping(): Promise<NamPingResult> {
    return this.call<NamPingResult>("ping", {});
  }

  cancel(jobId: string): void {
    const child = this.process.currentChild;
    if (this.disposed || !child) return;
    try {
      this.process.write(child, { id: this.nextIdValue("cancel"), method: "cancel", params: { jobId } });
    } catch {
      // The job already finished or its pipe closed; either way there is nothing left to cancel.
    }
  }

  dispose(): Promise<void> {
    if (!this.disposePromise) {
      this.disposed = true;
      this.failPending(new NamSidecarError("disposed", "The NAM sidecar was disposed."));
      this.disposePromise = this.process.stop();
    }
    return this.disposePromise;
  }

  private async call<T extends object>(
    method: string,
    input: Record<string, unknown>,
    options?: NamJobOptions,
  ): Promise<T> {
    if (this.disposed) {
      return Promise.reject(new NamSidecarError("disposed", "The NAM sidecar has been disposed."));
    }
    const id = this.nextIdValue("nam");
    const jobId = options?.jobId ?? `job-${id}`;
    const child = this.process.ensureChild();
    const params = { ...input, jobId };
    return new Promise<T>((resolveCall, rejectCall) => {
      const request: PendingRequest = {
        jobId,
        onProgress: options?.onProgress,
        resolve: (value) => resolveCall(value as T),
        reject: rejectCall,
      };
      this.pending.set(id, request);
      this.pendingByJob.set(jobId, request);
      try {
        this.process.write(child, { id, method, params });
      } catch (error) {
        this.pending.delete(id);
        this.pendingByJob.delete(jobId);
        rejectCall(new NamSidecarError("write_failed", `Could not send ${method}: ${describe(error)}`));
      }
    });
  }

  private nextIdValue(prefix: string): string {
    this.nextId += 1;
    return `${prefix}-${this.nextId}`;
  }

  private onStdoutLine(line: string): void {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      return; // library output is not protocol data; logs belong on stderr
    }
    if (!isRecord(value)) return;
    if (typeof value.method === "string") {
      this.onNotification(value.method, value.params);
      return;
    }
    this.onResponse(value);
  }

  private onNotification(method: string, params: unknown): void {
    if (method !== "progress" || !isRecord(params) || typeof params.jobId !== "string") return;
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
    if (typeof message.id !== "string") return;
    const request = this.pending.get(message.id);
    if (!request) return;
    this.pending.delete(message.id);
    this.pendingByJob.delete(request.jobId);
    if (isRecord(message.error)) {
      const code = messageText(message.error.code, "operation_failed");
      const detail = messageText(message.error.message, "The NAM sidecar reported an error.");
      request.reject(new NamSidecarError(code, detail));
      return;
    }
    if (isRecord(message.result)) {
      request.resolve(message.result);
      return;
    }
    request.reject(new NamSidecarError("protocol_error", "The NAM sidecar sent neither a result nor an error."));
  }

  private failPending(error: NamSidecarError): void {
    const requests = [...this.pending.values()];
    this.pending.clear();
    this.pendingByJob.clear();
    for (const request of requests) request.reject(error);
  }
}
