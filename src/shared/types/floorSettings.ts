// Floor/Unbound settings DTOs. Groups and rows come from the current connection; an old reading is never current.

type SettingsReadingStatus = "current" | "unavailable" | "unreadable" | "old-known" | "newer" | "malformed";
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
  /** Human labels for the matching choice values, when the firmware supplies words for them. */
  choiceLabels?: readonly string[];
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

export interface SettingsBackup {
  version: number;
  exportedAt?: string;
  values: Readonly<Record<string, unknown>>;
}

export type SettingsFileDialogRequest =
  | { do: "backup"; reading: SettingsReading }
  | { do: "restore"; reading: SettingsReading }
  | { do: "recovery"; reading: SettingsReading };

export type SettingsFileDialogResult =
  { ok: true; backup?: SettingsBackup; plan?: RestorePlan } | { ok: false; reason: string };

export type SettingsChangeResult = "confirmed" | "unchanged" | "refused" | "unknown";

export interface SettingsChangeOutcome {
  settingId: string;
  requestedValue: unknown;
  status: SettingsChangeResult;
  row?: SettingsRow;
  reading?: SettingsReading;
  reason?: string;
}
