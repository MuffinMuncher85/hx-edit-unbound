// A short, in-process queue for operations that need exclusive ownership of the Floor.
// Callers receive immutable operation snapshots; a cancelled queued task never invokes its work callback.

import type {
  DeviceOperation,
  DeviceOperationKind,
  DeviceOperationState,
  DeviceOperationTarget,
} from "../../shared/types/firmwareOperation";
import { newDeviceOperation } from "../../domain/backend/firmware/deviceOperation";

export interface FirmwareQueueContext {
  signal: AbortSignal;
  progress: (done: number, total: number, label?: string) => void;
}

export interface FirmwareQueueResult {
  result: Exclude<DeviceOperationState, "queued" | "preparing" | "writing" | "verifying">;
  detail?: string;
  value?: unknown;
}

type Watcher = (operation: DeviceOperation) => void;

/** Builds one serial queue without reaching into USB or the live editor session. */
export class FirmwareOperationQueue {
  private tail: Promise<void> = Promise.resolve();
  private readonly operations = new Map<number, DeviceOperation>();
  private readonly controllers = new Map<number, AbortController>();
  private readonly watchers = new Set<Watcher>();

  /** Notifies a subscriber whenever an operation changes; returns its unsubscribe function. */
  subscribe(watcher: Watcher): () => void {
    this.watchers.add(watcher);
    return () => this.watchers.delete(watcher);
  }

  /** Returns the current immutable snapshot for one operation. */
  get(id: number): DeviceOperation | undefined {
    return this.operations.get(id);
  }

  /** Queues work and resolves with its final state; work runs only after every prior item settles. */
  run(
    id: number,
    kind: DeviceOperationKind,
    target: DeviceOperationTarget,
    work: (context: FirmwareQueueContext) => Promise<FirmwareQueueResult>,
  ): Promise<DeviceOperation> {
    if (this.operations.has(id)) throw new Error(`Floor operation ${id} already exists.`);
    const controller = new AbortController();
    this.controllers.set(id, controller);
    this.publish(newDeviceOperation(id, kind, target));
    const result = this.tail.then(() => this.execute(id, controller, work));
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  /** Cancels a queued item immediately; a running item receives its abort signal and owns the post-handoff outcome. */
  cancel(id: number): boolean {
    const operation = this.operations.get(id);
    if (!operation || ["confirmed", "unchanged", "refused", "unknown", "cancelled", "failed"].includes(operation.state))
      return false;
    this.controllers.get(id)?.abort();
    if (operation.state === "queued") this.publish({ ...operation, state: "cancelled" });
    return true;
  }

  /** Runs one task after checking that it was not cancelled while waiting. */
  private async execute(
    id: number,
    controller: AbortController,
    work: (context: FirmwareQueueContext) => Promise<FirmwareQueueResult>,
  ): Promise<DeviceOperation> {
    const initial = this.operations.get(id);
    if (!initial) throw new Error(`Floor operation ${id} disappeared.`);
    if (controller.signal.aborted) return initial;
    this.publish({ ...initial, state: "preparing" });
    try {
      const outcome = await work({
        signal: controller.signal,
        progress: (done, total, label) => this.progress(id, done, total, label),
      });
      return this.finish(id, initial, outcome);
    } catch (error) {
      return this.fail(id, initial, error);
    } finally {
      this.controllers.delete(id);
    }
  }

  /** Publishes a progress update without changing a terminal operation's phase. */
  private progress(id: number, done: number, total: number, label?: string): void {
    const current = this.operations.get(id);
    if (current) this.publish({ ...current, progress: { done, total, ...(label === undefined ? {} : { label }) } });
  }

  /** Records the result returned by the work callback. */
  private finish(id: number, initial: DeviceOperation, outcome: FirmwareQueueResult): DeviceOperation {
    const current = this.operations.get(id) ?? initial;
    const complete = outcome.result === "confirmed" || outcome.result === "unchanged";
    const finished: DeviceOperation = {
      ...current,
      state: outcome.result,
      progress: complete ? { ...current.progress, done: current.progress.total } : current.progress,
      ...(outcome.detail === undefined ? {} : { detail: outcome.detail }),
      ...(outcome.value === undefined ? {} : { value: outcome.value }),
    };
    this.publish(finished);
    return finished;
  }

  /** Records an unexpected failure without inventing a device outcome. */
  private fail(id: number, initial: DeviceOperation, error: unknown): DeviceOperation {
    const current = this.operations.get(id) ?? initial;
    const failed: DeviceOperation = {
      ...current,
      state: "failed",
      detail: error instanceof Error ? error.message : String(error),
    };
    this.publish(failed);
    return failed;
  }

  /** Stores and announces an operation snapshot. */
  private publish(operation: DeviceOperation): void {
    this.operations.set(operation.id, operation);
    for (const watcher of this.watchers) watcher(operation);
  }
}
