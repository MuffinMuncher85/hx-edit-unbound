// Main settings coordinator: owns the current reading, runs one serialized read/change workflow and publishes
// typed messages for the Workbench settings page.

import type { SettingsWorkerParams } from "../../../domain/backend/firmware/workerProtocol";
import type { ServerMessage } from "../../../shared/protocol/messages";
import type { SettingsReading } from "../../../shared/types/floorSettings";
import { FloorSettingsWorker, type FloorSettingsPort, type FloorSettingsWorkerResult } from "./FloorSettingsWorker";

/** Holds the current settings lifecycle and emits one typed message per settling event. */
export class FloorSettingsService {
  private readonly worker: FloorSettingsWorker;
  private reading: SettingsReading | null = null;

  constructor(
    port: FloorSettingsPort,
    private readonly emit: (message: ServerMessage) => void = () => undefined,
  ) {
    this.worker = new FloorSettingsWorker(port);
  }

  /** Returns the latest reading only; an old or non-current reading is never presented as current. */
  currentReading(): SettingsReading | null {
    return this.reading;
  }

  /** Reads the current settings and publishes the reading when the Floor answered. */
  async read(): Promise<FloorSettingsWorkerResult> {
    const result = await this.worker.read();
    this.publish(result);
    return result;
  }

  /** Performs one explicit row change and publishes its outcome plus the resulting reading. */
  async change(params: SettingsWorkerParams): Promise<FloorSettingsWorkerResult> {
    const result = await this.worker.change(params);
    this.publish(result);
    return result;
  }

  /** Sends only typed messages built from the worker's actual result. */
  private publish(result: FloorSettingsWorkerResult): void {
    if (result.reading) {
      this.reading = result.reading;
      this.emit({ type: "floorSettingsReading", reading: result.reading });
    }
    if (result.outcome) this.emit({ type: "floorSettingsChange", outcome: result.outcome });
  }
}
