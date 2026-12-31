// Atomic local safety records for a migration. A capture copy is written before its send, so a stopped job can be
// resumed without guessing which number was already used.

import { readFile } from "node:fs/promises";
import path from "node:path";

import type { MigrationRow } from "../../../shared/types/floorCaptureIdentity";
import { writeBytesAtomic, writeJsonAtomic } from "../AtomicFile";

export interface MigrationJobRecord {
  format: 1 | 2;
  id: string;
  connectionId: string;
  rows: readonly MigrationRow[];
}

/** Keeps migration backup bytes and job state in one user-approved folder. */
export class CaptureMigrationFiles {
  constructor(private readonly folder: string) {}

  /** Writes a verified recovery copy before any send for this row. */
  async backupCapture(jobId: string, captureId: string, data: Uint8Array): Promise<string> {
    const safeJob = safeName(jobId);
    const target = path.join(this.folder, "Migration", safeJob, `${safeName(captureId)}.bak`);
    await writeBytesAtomic(target, data);
    return target;
  }

  /** Replaces the job record atomically after a row changes state. */
  async saveJob(record: MigrationJobRecord): Promise<void> {
    await writeJsonAtomic(path.join(this.folder, "Migration", `${safeName(record.id)}.json`), record);
  }

  /** Reads a valid job record for resume; an unreadable record is returned as absent, never as an empty job. */
  async loadJob(jobId: string): Promise<MigrationJobRecord | null> {
    try {
      const raw = JSON.parse(
        await readFile(path.join(this.folder, "Migration", `${safeName(jobId)}.json`), "utf8"),
      ) as unknown;
      return isMigrationJob(raw) ? raw : null;
    } catch {
      return null;
    }
  }
}

/** Prevents a record key from escaping the application-owned migration folder. */
function safeName(value: string): string {
  const name = value.replace(/[^A-Za-z0-9._-]/g, "_");
  return name && name !== "." && name !== ".." ? name : "record";
}

/** Accepts only a record shape that the migration service itself wrote. */
function isMigrationJob(value: unknown): value is MigrationJobRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    (record.format === 1 || record.format === 2) &&
    typeof record.id === "string" &&
    typeof record.connectionId === "string" &&
    Array.isArray(record.rows)
  );
}
