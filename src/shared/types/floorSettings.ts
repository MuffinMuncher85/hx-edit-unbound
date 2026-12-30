// Floor/Unbound settings DTOs. Groups and rows come from the current connection; an old reading is never current.

export type SettingsReadingStatus = "current" | "unavailable" | "unreadable" | "old-known" | "newer" | "malformed";
export type SettingsPermission =
  "writable-choice" | "writable-number" | "read-only" | "unknown" | "missing" | "future" | "invalid";

export interface SettingsRow {
  identifier: string;
  group: string;
  page: string;
  order: number;
  label: string;
  rawValue: unknown;
  displayValue: string;
  defaultValue?: unknown;
  changed: boolean;
  permission: SettingsPermission;
  range?: { min: number; max: number };
  choices?: readonly (string | number | boolean)[];
}

export interface SettingsGroup {
  title: string;
  pages: readonly string[];
  rows: readonly SettingsRow[];
}

export interface SettingsReading {
  connectionId: string;
  readAt: string;
  groups: readonly SettingsGroup[];
  status: SettingsReadingStatus;
  reason?: string;
}

export interface RestoreSkip {
  identifier: string;
  reason: "unsupported" | "invalid" | "out-of-range" | "not-a-number" | "absent";
}

export interface RestorePlan {
  toWrite: readonly { identifier: string; value: unknown }[];
  skip: readonly RestoreSkip[];
  currentReadingAt: string;
}
