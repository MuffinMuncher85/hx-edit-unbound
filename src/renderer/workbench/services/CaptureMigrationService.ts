// Renderer migration review state. The latest Main-published job is shown once in the Workbench note and dialog;
// stop/resume eligibility comes only from the job view, never guessed from local row state.

import type { CaptureMigrationView } from "../../../shared/types/floorCaptureIdentity";
import type { ServerMessage } from "../../../shared/protocol/messages";

export interface CaptureMigrationSnapshot {
  job: CaptureMigrationView | null;
}

/** Holds the last job published by Main for the migration review dialog. */
export class CaptureMigrationViewStore {
  private snapshot: CaptureMigrationSnapshot = { job: null };
  private readonly listeners = new Set<() => void>();

  /** Subscribes the notice/dialog to Main's migration view. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Returns the stable current migration snapshot. */
  readonly getSnapshot = (): CaptureMigrationSnapshot => this.snapshot;

  /** Consumes Main's typed migration view message. */
  receive(message: ServerMessage): boolean {
    if (message.type !== "captureMigration") return false;
    this.snapshot = { job: message.job };
    for (const listener of this.listeners) listener();
    return true;
  }

  /** Replaces the view with an explicit job from a review flow. */
  show(job: CaptureMigrationView): void {
    this.snapshot = { job };
    for (const listener of this.listeners) listener();
  }

  /** Dismisses the notice without changing the job record. */
  close(): void {
    this.snapshot = { job: null };
    for (const listener of this.listeners) listener();
  }
}

export const captureMigrationViewStore = new CaptureMigrationViewStore();

/** Whether a job has a row that Move or Resume can still handle. */
export function migrationHasWork(job: CaptureMigrationView): boolean {
  return job.rows.some((row) => ["pending", "stopped", "failed"].includes(row.state));
}

/** A short count line for the Workbench notice and the dialog header. */
export function migrationSummary(job: CaptureMigrationView): string {
  const verified = job.rows.filter((row) => row.state === "verified").length;
  return verified + " of " + job.rows.length + " captures confirmed" + (job.running ? " · moving…" : "");
}
