// Resumable Lite-capture migration executor. It re-reads the store before every row, writes a safety copy before
// upload and never re-sends a row whose number/identity already verifies.

import type { StoreEntry } from "../../../shared/types/floorCapture";
import type { MigrationRow } from "../../../shared/types/floorCaptureIdentity";
import type { CaptureMigrationFiles, MigrationJobRecord } from "./CaptureMigrationFiles";
import type { CaptureStoreWriteResult } from "./CaptureStoreWorkerAdapter";

export interface MigrationStorePort {
  list(): Promise<readonly StoreEntry[] | null>;
  upload(row: MigrationRow, data: Uint8Array): Promise<CaptureStoreWriteResult>;
}

export interface MigrationCaptureData {
  name: string;
  data: Uint8Array;
}

/** Executes one migration job and returns its updated durable record. */
export class CaptureMigrationWorker {
  constructor(
    private readonly files: CaptureMigrationFiles,
    private readonly store: MigrationStorePort,
  ) {}

  /** Runs from the first non-verified row; an abort signal stops after the capture currently being handled. */
  async run(
    record: MigrationJobRecord,
    readCapture: (row: MigrationRow) => Promise<MigrationCaptureData | null>,
    signal?: AbortSignal,
  ): Promise<MigrationJobRecord> {
    let current = record;
    for (let index = 0; index < current.rows.length; index += 1) {
      const row = current.rows[index];
      if (!row || row.state === "verified" || row.state === "blocked" || row.state === "skipped") continue;
      if (signal?.aborted) return this.stopRemaining(current, index);
      const next = await this.step(current, row, readCapture);
      current = next;
      await this.files.saveJob(current);
    }
    return current;
  }

  /** Performs one row after confirming it is not already present in a fresh store read. */
  private async step(
    record: MigrationJobRecord,
    row: MigrationRow,
    readCapture: (row: MigrationRow) => Promise<MigrationCaptureData | null>,
  ): Promise<MigrationJobRecord> {
    const entries = await this.store.list();
    if (entries === null)
      return replaceRow(record, row, { state: "blocked", detail: "The Floor's store could not be read; try again." });
    if (this.isVerified(row, entries))
      return replaceRow(record, row, { state: "verified", detail: "Already at this number in the store." });
    const conflict = this.conflictFor(row, entries);
    if (conflict) return replaceRow(record, row, { state: "blocked", detail: conflict });
    const source = await readCapture(row);
    if (!source)
      return replaceRow(record, row, { state: "failed", detail: "The capture copy is unavailable on this PC." });
    await this.files.backupCapture(record.id, row.captureId, source.data);
    let current = replaceRow(record, row, { state: "copying", detail: `Moving to Model ${row.toStoreNumber}.` });
    await this.files.saveJob(current);
    const write = await this.store.upload(row, source.data);
    if (!write.ok) return replaceRow(current, row, { state: "failed", detail: write.reason });
    const confirmed = await this.store.list();
    if (confirmed && this.isVerified(row, confirmed)) {
      return replaceRow(current, row, { state: "verified", detail: `Model ${write.number}.` });
    }
    return replaceRow(current, row, {
      state: "failed",
      detail: "The Floor did not confirm the capture at that number.",
    });
  }

  /** Checks the row's preserved number, version and content identity against a fresh list. */
  private isVerified(row: MigrationRow, entries: readonly StoreEntry[]): boolean {
    return entries.some(
      (entry) => entry.number === row.toStoreNumber && entry.kind === row.version && entry.identity === row.identity,
    );
  }

  /** Returns the reason a target cannot be written, or null when it is clear. */
  private conflictFor(row: MigrationRow, entries: readonly StoreEntry[]): string | null {
    const occupied = entries.find((entry) => entry.number === row.toStoreNumber);
    if (occupied) return `Number ${occupied.number} holds another capture (${occupied.name}).`;
    const duplicate = entries.find((entry) => entry.identity === row.identity);
    return duplicate ? `The same capture is already stored at Model ${duplicate.number}.` : null;
  }

  /** Marks all rows at and after the abort point as stopped without changing any verified row. */
  private stopRemaining(record: MigrationJobRecord, from: number): MigrationJobRecord {
    return {
      ...record,
      rows: record.rows.map((row, index) =>
        index >= from && row.state !== "verified"
          ? { ...row, state: "stopped", detail: "Stopped before this capture." }
          : row,
      ),
    };
  }
}

/** Replaces only the acting row and returns a new immutable job record. */
function replaceRow(record: MigrationJobRecord, row: MigrationRow, change: Partial<MigrationRow>): MigrationJobRecord {
  return {
    ...record,
    rows: record.rows.map((item) =>
      item.captureId === row.captureId && item.fromIrSlot === row.fromIrSlot ? { ...item, ...change } : item,
    ),
  };
}
