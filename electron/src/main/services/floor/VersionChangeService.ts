// Main version-change coordinator: owns the one running job, its abort signal and the typed plan/progress/result
// messages. The worker owns ordering and read-back; this service only exposes cancellation and message publication.

import type { VersionChangePlan, VersionChangeResult } from "../../../shared/types/floorCaptureIdentity";
import type { ServerMessage } from "../../../shared/protocol/messages";
import { VersionChangeWorker, type VersionChangeDevicePort } from "./VersionChangeWorker";

/** Runs one confirmed plan at a time and publishes its result plus ordered progress. */
export class VersionChangeService {
  private running: AbortController | null = null;

  constructor(
    private readonly worker = new VersionChangeWorker(),
    private readonly emit: (message: ServerMessage) => void = () => undefined,
  ) {}

  /** Executes a plan; only one job may run concurrently and a refusal sends no write. */
  execute(plan: VersionChangePlan, confirmed: boolean, port: VersionChangeDevicePort): VersionChangeResult {
    if (this.running) throw new Error("A version change is already running.");
    const abort = new AbortController();
    this.running = abort;
    this.emit({ type: "versionChangePlan", plan });
    try {
      const result = this.worker.run(plan, confirmed, port, abort.signal, (progress) =>
        this.emit({ type: "versionChangeProgress", progress }),
      );
      this.emit({ type: "versionChange", result });
      return result;
    } finally {
      this.running = null;
    }
  }

  /** Requests a stop before the next step; an in-flight write still follows its read-back path. */
  cancel(): boolean {
    if (!this.running) return false;
    this.running.abort();
    return true;
  }
}
