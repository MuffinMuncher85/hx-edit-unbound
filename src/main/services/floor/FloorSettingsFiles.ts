// Atomic local files for user-selected Unbound settings backups and the application-owned kept settings record.
// Invalid or newer files are reported and left untouched; neither file is treated as a live Floor reading.

import { readFile } from "node:fs/promises";

import type { SettingsReading } from "../../../shared/types/floorSettings";
import {
  parseKeptSettings,
  parseSettingsBackup,
  planSettingsRestore,
  type BackupParseResult,
  type KeptSettings,
} from "../../../domain/backend/firmware/settingsRecovery";
import { writeJsonAtomic } from "../AtomicFile";

/** Reads/writes the two settings recovery files only at paths selected by Main. */
export class FloorSettingsFiles {
  /** Writes a validated backup; a caller must pass the exact object it intends to export. */
  async writeBackup(
    path: string,
    backup: { version: number; exportedAt?: string; values: Readonly<Record<string, unknown>> },
  ): Promise<void> {
    if (backup.version !== 1) throw new Error("Only version 1 settings backups can be written.");
    await writeJsonAtomic(path, {
      kind: "hx-unbound-floor-settings",
      format: 1,
      ...(backup.exportedAt === undefined ? {} : { exportedAt: backup.exportedAt }),
      settings: Object.fromEntries(Object.entries(backup.values).map(([identifier, value]) => [identifier, { value }])),
    });
  }

  /** Reads and validates a user-selected backup without changing it. */
  async readBackup(path: string): Promise<BackupParseResult> {
    try {
      return parseSettingsBackup(JSON.parse(await readFile(path, "utf8")) as unknown);
    } catch {
      return { ok: false, reason: "invalid" };
    }
  }

  /** Writes the kept-settings record only when it is a complete record. */
  async writeKept(path: string, kept: KeptSettings): Promise<void> {
    if (!parseKeptSettings(kept)) throw new Error("The kept-settings record is incomplete.");
    await writeJsonAtomic(path, kept);
  }

  /** Reads a kept record; a missing, damaged or newer file means no recovery copy. */
  async readKept(path: string): Promise<KeptSettings | null> {
    try {
      return parseKeptSettings(JSON.parse(await readFile(path, "utf8")) as unknown);
    } catch {
      return null;
    }
  }

  /** Produces a review plan for a loaded backup and the current settings reading. */
  planRestore(
    backup: { version: number; exportedAt?: string; values: Readonly<Record<string, unknown>> },
    reading: SettingsReading,
  ) {
    return planSettingsRestore(backup, reading);
  }
}
