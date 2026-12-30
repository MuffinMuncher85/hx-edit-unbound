// Group and filter a floor-supplied settings reading without hard-coding newer Unbound pages.

import type {
  SettingsGroup,
  SettingsPermission,
  SettingsReading,
  SettingsRow,
} from "../../../shared/types/floorSettings";

const WRITABLE: readonly SettingsPermission[] = ["writable-choice", "writable-number"];

/** Creates stable groups in first-appearance order and sorts each group's rows by floor order. */
export function groupSettings(rows: readonly SettingsRow[]): SettingsGroup[] {
  const groups = new Map<string, { title: string; pages: string[]; rows: SettingsRow[] }>();
  for (const row of rows) {
    const group = groups.get(row.group) ?? { title: row.group, pages: [], rows: [] };
    if (!group.pages.includes(row.page)) group.pages.push(row.page);
    group.rows.push(row);
    groups.set(row.group, group);
  }
  return [...groups.values()].map((group) => ({
    title: group.title,
    pages: group.pages,
    rows: [...group.rows].sort((left, right) => left.order - right.order),
  }));
}

/** Keeps the same grouping while hiding rows known to be at their default. */
export function changedOnly(groups: readonly SettingsGroup[]): SettingsGroup[] {
  return groups
    .map((group) => ({ ...group, rows: group.rows.filter((row) => row.changed) }))
    .filter((group) => group.rows.length > 0);
}

/** Whether a row may expose a control. Unknown, missing, future and invalid rows are never writable. */
export function isWritableSetting(row: SettingsRow): boolean {
  return WRITABLE.includes(row.permission) && row.changed !== undefined;
}

/** Returns the rows that can be acted on, with an absent/read-only row kept visible elsewhere. */
export function editableRows(reading: SettingsReading): SettingsRow[] {
  if (reading.status !== "current") return [];
  return reading.groups.flatMap((group) => group.rows).filter(isWritableSetting);
}

/** Restricts a reading to rows from the current connection; a stale reading is not actionable. */
export function currentReading(reading: SettingsReading, connectionId: string): boolean {
  return reading.status === "current" && reading.connectionId === connectionId;
}
