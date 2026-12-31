// Main migration coordinator: owns the one running job, its abort signal and the job-state messages a view needs.

import type { CaptureMigrationView, MigrationRow } from "../../../shared/types/floorCaptureIdentity";
import type { ServerMessage } from "../../../shared/protocol/messages";
import type { CaptureMigrationFiles, MigrationJobRecord } from "./CaptureMigrationFiles";
import { CaptureMigrationWorker, type MigrationCaptureData, type MigrationStorePort } from "./CaptureMigrationWorker";

/** Whether a migrated job can be continued after a stop, interruption or failed row. */
export function migrationCanResume(record: MigrationJobRecord): boolean {
  return record.rows.some((row) => ["pending", "copying", "failed", "stopped"].includes(row.state));
}

/** Returns the public job view and its current action eligibility. */
function captureMigrationView(record: MigrationJobRecord, running: boolean): CaptureMigrationView {
  return {
    id: record.id,
    connectionId: record.connectionId,
    rows: record.rows,
    running,
    canResume: !running && migrationCanResume(record),
    canStop: running,
  };
}

/** Runs at most one migration job and emits its state to the renderer. */
export class CaptureMigrationService {
  private readonly worker: CaptureMigrationWorker;
  private running: { id: string; abort: AbortController } | null = null;

  constructor(
    files: CaptureMigrationFiles,
    store: MigrationStorePort,
    private readonly emit: (message: ServerMessage) => void = () => undefined,
  ) {
    this.worker = new CaptureMigrationWorker(files, store);
  }

  /** Starts a job from its reviewed record; only one job may mutate the Floor at a time. */
  async start(
    record: MigrationJobRecord,
    readCapture: (row: MigrationRow) => Promise<MigrationCaptureData | null>,
  ): Promise<MigrationJobRecord> {
    if (this.running) throw new Error("A migration is already running.");
    if (record.format !== 2) throw new Error("Re-plan this format-1 migration before executing it.");
    const abort = new AbortController();
    this.running = { id: record.id, abort };
    this.emit({ type: "captureMigration", job: captureMigrationView(record, true) });
    try {
      const result = await this.worker.run(record, readCapture, abort.signal);
      this.emit({ type: "captureMigration", job: captureMigrationView(result, false) });
      return result;
    } finally {
      if (this.running?.id === record.id) this.running = null;
    }
  }

  /** Stops after the capture currently in hand; it never kills an in-flight write. */
  stop(): boolean {
    if (!this.running) return false;
    this.running.abort.abort();
    return true;
  }

  /** Reports whether the job id currently owns the migration action. */
  isRunning(id?: string): boolean {
    return this.running !== null && (id === undefined || this.running.id === id);
  }
}
