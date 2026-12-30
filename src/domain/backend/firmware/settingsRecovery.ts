// Parse and filter user-selected Unbound settings backups without writing any Floor value.
// A restore plan contains only current, writable rows; invalid or unsupported entries are reported as skipped.

import type { RestorePlan, RestoreSkip, SettingsReading } from "../../../shared/types/floorSettings";
import { checkSettingValue } from "./settingsChange";

export interface SettingsBackup {
  version: number;
  exportedAt?: string;
  values: Readonly<Record<string, unknown>>;
}

export type BackupParseResult = { ok: true; backup: SettingsBackup } | { ok: false; reason: "invalid" | "newer" };

/** Reads the version-1 interchange shape, refusing newer formats instead of guessing their fields. */
export function parseSettingsBackup(value: unknown): BackupParseResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, reason: "invalid" };
  const record = value as Record<string, unknown>;
  if (record.kind !== "hx-unbound-floor-settings" || !Number.isInteger(record.format))
    return { ok: false, reason: "invalid" };
  if ((record.format as number) > 1) return { ok: false, reason: "newer" };
  if (record.format !== 1 || !record.settings || typeof record.settings !== "object" || Array.isArray(record.settings))
    return { ok: false, reason: "invalid" };
  const values: Record<string, unknown> = {};
  for (const [identifier, item] of Object.entries(record.settings as Record<string, unknown>)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return { ok: false, reason: "invalid" };
    const row = item as Record<string, unknown>;
    if (row.value === undefined || !["string", "number", "boolean"].includes(typeof row.value))
      return { ok: false, reason: "invalid" };
    values[identifier] = row.value;
  }
  return {
    ok: true,
    backup: { version: 1, values, ...(typeof record.exportedAt === "string" ? { exportedAt: record.exportedAt } : {}) },
  };
}

/** Builds a restore plan from the current complete reading, marking every unsupported or invalid value. */
export function planSettingsRestore(backup: SettingsBackup, reading: SettingsReading): RestorePlan {
  const rows = new Map(reading.groups.flatMap((group) => group.rows).map((row) => [row.identifier, row]));
  const toWrite: { identifier: string; value: unknown }[] = [];
  const skip: RestoreSkip[] = [];
  if (reading.status !== "current") return { toWrite, skip, currentReadingAt: reading.readAt };
  for (const [identifier, value] of Object.entries(backup.values)) {
    const row = rows.get(identifier);
    if (!row) {
      skip.push({ identifier, reason: "unsupported" });
      continue;
    }
    if (row.permission === "writable-number" && typeof value !== "number") {
      skip.push({ identifier, reason: "not-a-number" });
      continue;
    }
    const valid = checkSettingValue(row, value);
    if (!valid.ok) {
      skip.push({ identifier, reason: valid.reason === "out-of-range" ? "out-of-range" : "invalid" });
      continue;
    }
    if (row.rawValue !== value) toWrite.push({ identifier, value });
  }
  return { toWrite, skip, currentReadingAt: reading.readAt };
}

export interface KeptSettings {
  format: 1;
  capturedAt: string;
  sourceFirmware: string;
  values: Readonly<Record<string, unknown>>;
  userOwned: readonly string[];
  pendingQuestionAt?: string;
}

/** Validates the application-owned kept record; a damaged record is treated as "no copy". */
export function parseKeptSettings(value: unknown): KeptSettings | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.format !== 1 || typeof record.capturedAt !== "string" || typeof record.sourceFirmware !== "string")
    return null;
  if (!record.values || typeof record.values !== "object" || Array.isArray(record.values)) return null;
  if (!Array.isArray(record.userOwned) || !record.userOwned.every((item) => typeof item === "string")) return null;
  const values: Record<string, unknown> = {};
  for (const [identifier, item] of Object.entries(record.values as Record<string, unknown>)) {
    if (!["string", "number", "boolean"].includes(typeof item)) return null;
    values[identifier] = item;
  }
  return {
    format: 1,
    capturedAt: record.capturedAt,
    sourceFirmware: record.sourceFirmware,
    values,
    userOwned: record.userOwned as string[],
    ...(typeof record.pendingQuestionAt === "string" ? { pendingQuestionAt: record.pendingQuestionAt } : {}),
  };
}

/** Builds the recovery candidates from the player's own kept values only after a fresh current reading. */
export function recoveryRestorePlan(kept: KeptSettings, reading: SettingsReading): RestorePlan {
  return planSettingsRestore({ version: 1, values: kept.values }, reading);
}

export type SettingsRecoveryDecision =
  { status: "first" } | { status: "kept" } | { status: "reset"; plan: RestorePlan };

/** Detects an obvious post-install reset: a kept non-default value now reads at its default on the Floor. */
export function decideSettingsRecovery(kept: KeptSettings | null, reading: SettingsReading): SettingsRecoveryDecision {
  if (!kept) return { status: "first" };
  if (reading.status !== "current") return { status: "kept" };
  const rows = reading.groups.flatMap((group) => group.rows);
  const reset = rows.some((row) => {
    if (row.defaultValue === undefined || row.rawValue !== row.defaultValue) return false;
    const old = kept.values[row.identifier];
    return old !== undefined && old !== row.defaultValue;
  });
  if (!reset) return { status: "kept" };
  return { status: "reset", plan: recoveryRestorePlan(kept, reading) };
}
