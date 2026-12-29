// The session worker's side of the browser-open bridge: posts a correlated request to the main process and
// waits a bounded time for the boolean answer.

import {
  type LiveWorkerOpenUrlReply,
  type LiveWorkerOpenUrlRequest,
} from "../../domain/backend/live/liveWorkerProtocol";

export interface OpenUrlBridgeOptions {
  post: (request: LiveWorkerOpenUrlRequest) => void;
  timeoutMs?: number;
}

interface PendingOpen {
  resolve: (opened: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
}

const DEFAULT_TIMEOUT_MS = 10000;

export class OpenUrlBridge {
  private readonly pending = new Map<number, PendingOpen>();
  private readonly timeoutMs: number;
  private nextId = 1;

  /** Initializes the OpenUrlBridge instance and its dependencies. */
  constructor(private readonly options: OpenUrlBridgeOptions) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  /** Implements the `open` operation. */
  readonly open = (url: string): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      const id = this.nextId++;
      const timer = setTimeout(() => this.settle(id, false), this.timeoutMs);
      this.pending.set(id, { resolve, timer });
      try {
        this.options.post({ id, method: "open-url", url });
      } catch {
        this.settle(id, false);
      }
    });
  };

  /** Consume a main-process reply; false when it matches no pending open. */
  handleReply(reply: LiveWorkerOpenUrlReply): boolean {
    if (!this.pending.has(reply.id)) return false;
    this.settle(reply.id, reply.payload);
    return true;
  }

  /** Resolve every waiting open with false, e.g. when the session closes or is cancelled. */
  cancelPending(): void {
    for (const id of [...this.pending.keys()]) this.settle(id, false);
  }

  /** Implements the `settle` helper in the open URL bridge module. */
  private settle(id: number, opened: boolean): void {
    const pending = this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id);
    clearTimeout(pending.timer);
    pending.resolve(opened);
  }
}
