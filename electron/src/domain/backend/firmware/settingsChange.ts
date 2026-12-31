// Validate a single settings change against the row the player actually saw.
// The caller reads that row again immediately before writing and uses these same rules to compare it.

import type { SettingsRow } from "../../../shared/types/floorSettings";

export type SettingsChangeCheck =
  | { ok: true }
  | { ok: false; reason: "read-only" | "invalid" | "stale" | "unchanged" | "out-of-range" | "invalid-choice" };

/** Checks a value against the permission, range or explicit choices of its row. */
export function checkSettingValue(row: SettingsRow, value: unknown): SettingsChangeCheck {
  if (
    row.permission === "read-only" ||
    row.permission === "unknown" ||
    row.permission === "missing" ||
    row.permission === "future" ||
    row.permission === "invalid"
  ) {
    return { ok: false, reason: "read-only" };
  }
  if (row.permission === "writable-number") {
    if (typeof value !== "number" || !Number.isFinite(value)) return { ok: false, reason: "invalid" };
    if (row.range && (value < row.range.min || value > row.range.max)) return { ok: false, reason: "out-of-range" };
    return { ok: true };
  }
  if (!row.choices || !row.choices.includes(value as string | number | boolean))
    return { ok: false, reason: "invalid-choice" };
  return { ok: true };
}

/** Compares a chosen value with the observed row and the value read immediately before the write. */
export function prepareSettingChange(
  row: SettingsRow,
  expectedValue: unknown,
  freshValue: unknown,
  value: unknown,
): SettingsChangeCheck {
  if (freshValue !== expectedValue) return { ok: false, reason: "stale" };
  if (value === expectedValue) return { ok: false, reason: "unchanged" };
  return checkSettingValue(row, value);
}
