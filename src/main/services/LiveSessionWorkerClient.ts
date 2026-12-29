// Main-process client for the USB session worker. It correlates requests, serialises them (the session is
// synchronous in the worker) and exposes the same local API surface as the demo session.

import { join } from "node:path";
import { Worker } from "node:worker_threads";

import {
  isLiveWorkerResponse,
  liveWorkerOpenUrlReply,
  parseLiveWorkerOpenUrlRequest,
  type LiveWorkerOpenUrlRequest,
  type LiveWorkerOpenOptions,
  type LiveWorkerOpenResult,
} from "../../domain/backend/live/liveWorkerProtocol";
import type { ToneBrowserOpener } from "../../domain/backend/tone3000";
import type { DemoLibraryView } from "../../domain/backend/session/types";
import type { ServerMessage } from "../../shared/protocol/messages";
import type { LocalSessionApi } from "./SessionApi";

interface Pending {
  resolve: (payload: unknown) => void;
  reject: (error: Error) => void;
}

type LiveWorkerBody =
  | { method: "open"; options: LiveWorkerOpenOptions }
  | { method: "ask"; request: unknown }
  | { method: "poll" }
  | { method: "preset" }
  | { method: "import-document"; document: unknown }
  | { method: "import-native"; data: Uint8Array; filename: string }
  | { method: "import-nam"; data: Uint8Array; filename: string }
  | { method: "import-capture"; data: Uint8Array; filename: string }
  | { method: "import-ir"; data: Uint8Array; filename: string }
  | { method: "import-picture"; value: unknown }
  | { method: "export-native"; suffix?: string }
  | { method: "export-nam"; identity: string }
  | { method: "library-view" }
  | { method: "status" }
  | { method: "close" };

export class LiveWorkerError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "LiveWorkerError";
    this.code = code;
  }
}

function defaultWorkerPath(): string {
  return join(__dirname, "..", "workers", "usb-hardware.worker.js");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function messagesOf(payload: unknown): ServerMessage[] {
  if (!Array.isArray(payload)) throw new Error("the live worker answered with a non-list message payload");
  return payload as ServerMessage[];
}

function openResultOf(payload: unknown): LiveWorkerOpenResult {
  if (!isRecord(payload) || !isRecord(payload.folders) || !Array.isArray(payload.boot)) {
    throw new Error("the live worker answered the open request without folders and boot messages");
  }
  const folders: Record<string, string> = {};
  for (const [host, folder] of Object.entries(payload.folders)) {
    if (typeof folder === "string") folders[host] = folder;
  }
  return { folders, boot: payload.boot as ServerMessage[] };
}

function exportFileOf(payload: unknown): [string, Uint8Array] | null {
  if (payload === null) return null;
  if (!Array.isArray(payload) || payload.length !== 2) {
    throw new Error("the live worker answered the native export without a file");
  }
  const name = payload[0];
  const data = payload[1];
  if (typeof name !== "string" || !(data instanceof Uint8Array)) {
    throw new Error("the live worker answered the native export with a malformed file");
  }
  return [name, data];
}

export class LiveSessionWorkerClient implements LocalSessionApi {
  private worker: Worker | null = null;
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  private queue: Promise<void> = Promise.resolve();
  private boot: ServerMessage[] = [];
  private sessionFolders: Record<string, string> = {};

  constructor(
    private readonly workerPath = defaultWorkerPath(),
    private readonly openBrowser: ToneBrowserOpener = () => false,
  ) {}

  get folders(): Record<string, string> {
    return { ...this.sessionFolders };
  }

  private ensureWorker(): Worker {
    if (this.worker !== null) return this.worker;
    const worker = new Worker(this.workerPath);
    worker.on("message", (raw: unknown) => this.onMessage(raw));
    worker.on("error", (error: Error) => this.failAll(error));
    worker.on("exit", (code: number) => {
      if (this.worker === worker) this.worker = null;
      this.failAll(new Error("the live worker exited with code " + code));
    });
    this.worker = worker;
    return worker;
  }

  private onMessage(raw: unknown): void {
    const openUrl = parseLiveWorkerOpenUrlRequest(raw);
    if (openUrl !== null) {
      void this.answerOpenUrl(openUrl);
      return;
    }
    if (!isLiveWorkerResponse(raw)) return;
    const pending = this.pending.get(raw.id);
    if (pending === undefined) return;
    this.pending.delete(raw.id);
    if (raw.ok) pending.resolve(raw.payload);
    else pending.reject(new LiveWorkerError(raw.error.code, raw.error.message));
  }

  private async answerOpenUrl(request: LiveWorkerOpenUrlRequest): Promise<void> {
    let opened = false;
    try {
      opened = Boolean(await Promise.resolve(this.openBrowser(request.url)));
    } catch {
      opened = false;
    }
    const worker = this.worker;
    if (worker === null) return;
    try {
      worker.postMessage(liveWorkerOpenUrlReply(request.id, opened));
    } catch {
      // The worker was terminated while the browser was opening.
    }
  }

  private failAll(error: Error): void {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }

  private post<T>(body: LiveWorkerBody): Promise<T> {
    const work = (): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        const id = this.nextId++;
        const worker = this.ensureWorker();
        this.pending.set(id, {
          resolve: (payload) => resolve(payload as T),
          reject,
        });
        try {
          worker.postMessage({ id, ...body });
        } catch (error) {
          this.pending.delete(id);
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    const result = this.queue.then(work, work);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async open(options: LiveWorkerOpenOptions): Promise<LiveWorkerOpenResult> {
    const payload = await this.post<unknown>({ method: "open", options });
    let result: LiveWorkerOpenResult;
    try {
      result = openResultOf(payload);
    } catch (error) {
      this.terminateWorker();
      throw error;
    }
    this.boot = result.boot;
    this.sessionFolders = result.folders;
    return result;
  }

  bootMessages(): ServerMessage[] {
    return [...this.boot];
  }

  async handle(request: unknown): Promise<ServerMessage[]> {
    return messagesOf(await this.post<unknown>({ method: "ask", request }));
  }

  async presetDocument(): Promise<unknown> {
    return this.post<unknown>({ method: "preset" });
  }

  async importDocument(document: unknown): Promise<ServerMessage[]> {
    return messagesOf(await this.post<unknown>({ method: "import-document", document }));
  }

  async importNativeData(data: Uint8Array, filename: string): Promise<ServerMessage[]> {
    return messagesOf(await this.post<unknown>({ method: "import-native", data, filename }));
  }

  async importNamData(data: Uint8Array, filename: string): Promise<ServerMessage[]> {
    return messagesOf(await this.post<unknown>({ method: "import-nam", data, filename }));
  }

  async importCaptureData(data: Uint8Array, filename: string): Promise<ServerMessage[]> {
    return messagesOf(await this.post<unknown>({ method: "import-capture", data, filename }));
  }

  async importIrData(data: Uint8Array, filename: string): Promise<ServerMessage[]> {
    return messagesOf(await this.post<unknown>({ method: "import-ir", data, filename }));
  }

  async importDemoPicture(value: unknown): Promise<ServerMessage[]> {
    return messagesOf(await this.post<unknown>({ method: "import-picture", value }));
  }

  async exportNativeData(suffix?: string): Promise<[string, Uint8Array] | null> {
    const payload = await this.post<unknown>({
      method: "export-native",
      ...(suffix === undefined ? {} : { suffix }),
    });
    return exportFileOf(payload);
  }

  async exportNamData(identity: string): Promise<[string, Uint8Array] | null> {
    return exportFileOf(await this.post<unknown>({ method: "export-nam", identity }));
  }

  async libraryView(): Promise<DemoLibraryView> {
    return this.post<DemoLibraryView>({ method: "library-view" });
  }

  async deviceStatus(): Promise<unknown> {
    return this.post<unknown>({ method: "status" });
  }

  async poll(): Promise<ServerMessage[]> {
    return messagesOf(await this.post<unknown>({ method: "poll" }));
  }

  private terminateWorker(): void {
    const worker = this.worker;
    this.worker = null;
    if (worker !== null) void worker.terminate();
  }

  async close(): Promise<void> {
    if (this.worker === null) return;
    try {
      await this.post<unknown>({ method: "close" });
    } catch {
      // The worker may have gone away with the unit; closing is best effort.
    }
    this.terminateWorker();
    this.boot = [];
    this.sessionFolders = {};
  }
}
