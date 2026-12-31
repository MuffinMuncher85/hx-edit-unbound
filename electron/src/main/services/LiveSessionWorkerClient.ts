// Main-process client for the USB session worker. It correlates requests, serialises them (the session is
// synchronous in the worker) and exposes the same local API surface as the demo session.

import { join } from "node:path";
import { Worker } from "node:worker_threads";

import {
  isLiveWorkerResponse,
  liveWorkerOpenUrlReply,
  parseLiveWorkerEvent,
  parseLiveWorkerOpenUrlRequest,
  type LiveWorkerOpenUrlRequest,
  type LiveWorkerOpenOptions,
  type LiveWorkerOpenResult,
} from "../../domain/backend/live/liveWorkerProtocol";
import type { ToneBrowserOpener } from "../../domain/backend/tone3000";
import type { FirmwareWorkerRequest, FirmwareWorkerResponse } from "../../domain/backend/firmware/workerProtocol";
import type { DemoLibraryView } from "../../domain/backend/session/types";
import type { ServerMessage } from "../../shared/protocol/messages";
import type { LocalSessionApi } from "./SessionApi";
import { exportFileOf, messagesOf, openResultOf, type LiveWorkerBody } from "./LiveWorkerPayloads";

interface Pending {
  resolve: (payload: unknown) => void;
  reject: (error: Error) => void;
}

export class LiveWorkerError extends Error {
  readonly code: string;

  /** Initializes the LiveWorkerError instance and its dependencies. */
  constructor(code: string, message: string) {
    super(message);
    this.name = "LiveWorkerError";
    this.code = code;
  }
}

/** Returns the default worker path. */
function defaultWorkerPath(): string {
  return join(__dirname, "..", "workers", "usb-hardware.worker.js");
}

export class LiveSessionWorkerClient implements LocalSessionApi {
  private worker: Worker | null = null;
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  private queue: Promise<void> = Promise.resolve();
  private sessionFolders: Record<string, string> = {};
  private messageSink: ((messages: ServerMessage[]) => void) | null = null;

  /** Initializes the LiveSessionWorkerClient instance and its dependencies. */
  constructor(
    private readonly workerPath = defaultWorkerPath(),
    private readonly openBrowser: ToneBrowserOpener = () => false,
  ) {}

  /** Sets the receiver for unsolicited live messages (unit notifications and their state). */
  setMessageSink(sink: ((messages: ServerMessage[]) => void) | null): void {
    this.messageSink = sink;
  }

  /** Returns the folders value. */
  get folders(): Record<string, string> {
    return { ...this.sessionFolders };
  }

  /** Ensures the worker. */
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

  /** Handles the message event. */
  private onMessage(raw: unknown): void {
    const openUrl = parseLiveWorkerOpenUrlRequest(raw);
    if (openUrl !== null) {
      void this.answerOpenUrl(openUrl);
      return;
    }
    const event = parseLiveWorkerEvent(raw);
    if (event !== null) {
      this.messageSink?.(event.messages);
      return;
    }
    if (!isLiveWorkerResponse(raw)) return;
    const pending = this.pending.get(raw.id);
    if (pending === undefined) return;
    this.pending.delete(raw.id);
    if (raw.ok) pending.resolve(raw.payload);
    else pending.reject(new LiveWorkerError(raw.error.code, raw.error.message));
  }

  /** Implements the `answerOpenUrl` helper in the live session worker client module. */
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

  /** Implements the `failAll` helper in the live session worker client module. */
  private failAll(error: Error): void {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }

  /** Implements the `post` helper in the live session worker client module. */
  private post<T>(body: LiveWorkerBody): Promise<T> {
    /** Implements the `work` helper in the live session worker client module. */
    const work = (): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        const id = this.nextId++;
        const worker = this.ensureWorker();
        this.pending.set(id, {
          /** Implements the `resolve` operation. */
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

  /** Implements the `open` operation. */
  async open(options: LiveWorkerOpenOptions): Promise<LiveWorkerOpenResult> {
    const payload = await this.post<unknown>({ method: "open", options });
    let result: LiveWorkerOpenResult;
    try {
      result = openResultOf(payload);
    } catch (error) {
      this.terminateWorker();
      throw error;
    }
    this.sessionFolders = result.folders;
    return result;
  }

  /** Reads fresh boot messages from the worker so unit-side changes reach the page. */
  async bootMessages(): Promise<ServerMessage[]> {
    return messagesOf(await this.post<unknown>({ method: "boot" }));
  }

  /** Implements the `handle` operation. */
  async handle(request: unknown): Promise<ServerMessage[]> {
    return messagesOf(await this.post<unknown>({ method: "ask", request }));
  }

  /** Implements the `presetDocument` helper in the live session worker client module. */
  async presetDocument(): Promise<unknown> {
    return this.post<unknown>({ method: "preset" });
  }

  /** Imports the document. */
  async importDocument(document: unknown): Promise<ServerMessage[]> {
    return messagesOf(await this.post<unknown>({ method: "import-document", document }));
  }

  /** Imports the native data. */
  async importNativeData(data: Uint8Array, filename: string): Promise<ServerMessage[]> {
    return messagesOf(await this.post<unknown>({ method: "import-native", data, filename }));
  }

  /** Imports the NAM data. */
  async importNamData(data: Uint8Array, filename: string): Promise<ServerMessage[]> {
    return messagesOf(await this.post<unknown>({ method: "import-nam", data, filename }));
  }

  /** Imports the capture data. */
  async importCaptureData(data: Uint8Array, filename: string): Promise<ServerMessage[]> {
    return messagesOf(await this.post<unknown>({ method: "import-capture", data, filename }));
  }

  /** Imports the IR data. */
  async importIrData(data: Uint8Array, filename: string): Promise<ServerMessage[]> {
    return messagesOf(await this.post<unknown>({ method: "import-ir", data, filename }));
  }

  /** Imports the demo picture. */
  async importDemoPicture(value: unknown): Promise<ServerMessage[]> {
    return messagesOf(await this.post<unknown>({ method: "import-picture", value }));
  }

  /** Exports the native data. */
  async exportNativeData(suffix?: string): Promise<[string, Uint8Array] | null> {
    const payload = await this.post<unknown>({
      method: "export-native",
      ...(suffix === undefined ? {} : { suffix }),
    });
    return exportFileOf(payload);
  }

  /** Exports the NAM data. */
  async exportNamData(identity: string): Promise<[string, Uint8Array] | null> {
    return exportFileOf(await this.post<unknown>({ method: "export-nam", identity }));
  }

  /** Returns the library view. */
  async libraryView(): Promise<DemoLibraryView> {
    return this.post<DemoLibraryView>({ method: "library-view" });
  }

  /** Implements the `deviceStatus` helper in the live session worker client module. */
  async deviceStatus(): Promise<unknown> {
    return this.post<unknown>({ method: "status" });
  }

  /** Sends one serialized firmware operation to the USB worker. */
  async firmware(request: FirmwareWorkerRequest): Promise<FirmwareWorkerResponse> {
    return this.post<FirmwareWorkerResponse>({ method: "firmware", request });
  }

  /** Implements the `poll` helper in the live session worker client module. */
  async poll(): Promise<ServerMessage[]> {
    return messagesOf(await this.post<unknown>({ method: "poll" }));
  }

  /** Implements the `terminateWorker` helper in the live session worker client module. */
  private terminateWorker(): void {
    const worker = this.worker;
    this.worker = null;
    if (worker !== null) void worker.terminate();
  }

  /** Implements the `close` operation. */
  async close(): Promise<void> {
    if (this.worker === null) return;
    try {
      await this.post<unknown>({ method: "close" });
    } catch {
      // The worker may have gone away with the unit; closing is best effort.
    }
    this.terminateWorker();
    this.sessionFolders = {};
  }
}
