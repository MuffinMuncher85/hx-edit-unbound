// Offline Floor profiles used by firmware tests. Nothing here opens USB or reads player data.
// Failure switches make a write report "unknown" so callers must read back before retrying.

import type {
  CaptureKind,
  FirmwareCapabilities,
  FirmwareCapabilityState,
  FirmwareNamBlock,
} from "../../../src/shared/types/floorFirmware";
import type { SettingsReading, SettingsRow } from "../../../src/shared/types/floorSettings";

export type FirmwareProfileName =
  | "no-store"
  | "full-only-store"
  | "all-kinds-store"
  | "unsupported-store"
  | "settings-valid"
  | "settings-malformed"
  | "settings-newer"
  | "metronome"
  | "helix-lt";

export interface SimulatedStoreEntry {
  number: number;
  kind: CaptureKind;
  identity: string;
  name: string;
}

export type SimulatedWriteResult =
  | { result: "confirmed"; number: number }
  | { result: "refused"; reason: string }
  | { result: "unknown"; number?: number };

/** Shared synthetic blocks, with the optional blocks enabled by a profile. */
function blocks(full: boolean, lighter: boolean, pedal: boolean): FirmwareNamBlock[] {
  const out: FirmwareNamBlock[] = [{ symbol: "HD2_AmpNAMLite", name: "NAM A2 Lite", load: 36 }];
  if (pedal) out.push({ symbol: "HD2_AmpNAMPedal", name: "NAM Pedal", load: 7.5 });
  if (lighter) {
    out.push({ symbol: "HD2_AmpNAMLite16", name: "NAM Lite 16", load: 28 });
    out.push({ symbol: "HD2_AmpNAMLite14", name: "NAM Lite 14", load: 25.75 });
  }
  if (full) {
    out.push({ symbol: "HD2_AmpNAMA2Full", name: "NAM A2 Full", load: 1 });
    out.push({ symbol: "HD2_AmpNAMEngine", name: "NAM Engine", load: 0 });
  }
  return out;
}

/** Builds one immutable capability answer for a named offline profile. */
export function profileCapabilities(name: FirmwareProfileName): FirmwareCapabilities {
  const base = {
    connectionId: `sim-${name}`,
    floorModel: name === "helix-lt" ? ("helix-lt" as const) : ("helix-floor" as const),
    capturedAt: "2026-12-30T12:00:00.000Z",
  };
  if (name === "no-store") {
    return { ...base, captureStore: { mode: "none", kinds: [] }, namBlocks: blocks(false, false, false), settingsTable: { state: "absent" }, metronome: false };
  }
  if (name === "full-only-store") {
    return { ...base, captureStore: { mode: "full-only", kinds: ["full"] }, namBlocks: blocks(true, false, false), settingsTable: { state: "absent" }, metronome: false };
  }
  if (name === "all-kinds-store") {
    return { ...base, captureStore: { mode: "all-kinds", kinds: ["full", "original", "light16", "light14", "pedal"] }, namBlocks: blocks(true, true, true), settingsTable: { state: "valid", format: 1 }, metronome: true };
  }
  if (name === "unsupported-store") {
    return { ...base, captureStore: { mode: "all-kinds", kinds: ["full", "original"] }, namBlocks: blocks(false, true, false), settingsTable: { state: "valid", format: 2 }, metronome: false };
  }
  if (name === "settings-valid" || name === "helix-lt") {
    return { ...base, captureStore: { mode: "none", kinds: [] }, namBlocks: blocks(false, false, false), settingsTable: { state: "valid", format: 1 }, metronome: false };
  }
  if (name === "metronome") {
    return { ...base, captureStore: { mode: "none", kinds: [] }, namBlocks: blocks(false, true, false), settingsTable: { state: "valid", format: 1 }, metronome: true };
  }
  return { ...base, captureStore: { mode: "none", kinds: [] }, namBlocks: blocks(false, false, false), settingsTable: { state: name === "settings-newer" ? "newer" : "invalid", format: 2 }, metronome: false };
}

/** Returns the profile in the state a page receives from the current connection. */
export function profileState(name: FirmwareProfileName): FirmwareCapabilityState {
  return { status: "current", capabilities: profileCapabilities(name) };
}

/** Builds the synthetic settings tables for the profiles that report a valid settings surface. */
function settingsRows(): SettingsRow[] {
  const row = (
    identifier: string,
    group: string,
    page: string,
    order: number,
    label: string,
    rawValue: unknown,
    defaultValue: unknown,
    permission: SettingsRow["permission"],
    extra: Partial<SettingsRow> = {},
  ): SettingsRow => ({
    identifier,
    group,
    page,
    order,
    label,
    rawValue,
    displayValue: String(rawValue),
    defaultValue,
    changed: rawValue !== defaultValue,
    permission,
    ...extra,
  });
  return [
    row("tap-tempo-led", "Preferences", "Page 1", 1, "Tap Tempo LED", false, true, "writable-choice", {
      choices: [true, false],
    }),
    row("auto-impedance", "Preferences", "Page 1", 2, "Auto Impedance", 3, 1, "writable-number", {
      range: { min: 1, max: 16 },
    }),
    row("preset-numbering", "MIDI/Tempo", "Page 1", 1, "Preset Numbering", "bank", "bank", "writable-choice", {
      choices: ["bank", "program"],
    }),
    row("serial-number", "Preferences", "Page 2", 1, "Serial Number", "FLOOR-1", "FLOOR-1", "read-only"),
    row("future-mode", "Preferences", "Page 2", 2, "Future Mode", 9, 9, "future"),
    row("missing-row", "Preferences", "Page 2", 3, "Missing Row", null, null, "missing"),
    row("per-preset", "Unbound", "Unbound: Interface", 1, "Per Preset Metronome", true, true, "writable-choice", {
      choices: [true, false],
    }),
    row(
      "0xE8",
      "Unbound",
      "Unbound: Interface",
      2,
      "Model Names",
      0,
      0,
      "writable-choice",
      { choices: [0, 1] },
    ),
  ];
}

/** Returns a mutable synthetic settings reading for a profile without inventing data for unsupported firmware. */
export function profileSettingsReading(name: FirmwareProfileName): SettingsReading {
  const readAt = "2026-12-30T12:00:00.000Z";
  if (name === "settings-malformed") {
    return {
      connectionId: `sim-${name}`,
      readAt,
      groups: [],
      status: "malformed",
      reason: "The Floor's settings table could not be read.",
    };
  }
  if (name === "settings-newer") {
    return {
      connectionId: `sim-${name}`,
      readAt,
      groups: [],
      status: "newer",
      reason: "Update HX Edit Unbound to read this Floor's settings.",
    };
  }
  const current = ["settings-valid", "metronome", "helix-lt", "all-kinds-store"].includes(name);
  if (!current) {
    return {
      connectionId: `sim-${name}`,
      readAt,
      groups: [],
      status: "unavailable",
      reason: "This firmware has no readable settings table.",
    };
  }
  const rows = settingsRows();
  const groups = [...new Set(rows.map((item) => item.group))].map((title) => ({
    title,
    pages: [...new Set(rows.filter((item) => item.group === title).map((item) => item.page))],
    rows: rows.filter((item) => item.group === title),
  }));
  return { connectionId: `sim-${name}`, readAt, groups, status: "current" };
}

/** A tiny in-memory capture store for placement and failure-path tests. */
export class FloorSimulator {
  readonly capabilities: FirmwareCapabilities;
  store = new Map<number, SimulatedStoreEntry>();
  listUnreadable = false;
  failNextWriteAsUnknown = false;
  private settings: SettingsReading;
  failNextSettingWriteAsUnknown = false;

  constructor(name: FirmwareProfileName) {
    this.capabilities = profileCapabilities(name);
    this.settings = profileSettingsReading(name);
  }

  /** Returns null for an incomplete/unreadable listing, never an empty valid store. */
  listStore(): SimulatedStoreEntry[] | null {
    if (this.listUnreadable) return null;
    return [...this.store.values()].sort((left, right) => left.number - right.number);
  }

  /** Writes a capture only where the current profile declares its kind supported. */
  write(entry: SimulatedStoreEntry): SimulatedWriteResult {
    if (!this.capabilities.captureStore.kinds.includes(entry.kind)) return { result: "refused", reason: "This firmware does not keep that capture kind in its store." };
    const occupied = this.store.get(entry.number);
    if (occupied && occupied.identity !== entry.identity) return { result: "refused", reason: "Another capture occupies that number." };
    this.store.set(entry.number, entry);
    if (this.failNextWriteAsUnknown) {
      this.failNextWriteAsUnknown = false;
      return { result: "unknown", number: entry.number };
    }
    return { result: "confirmed", number: entry.number };
  }

  /** Returns a fresh copy of the current synthetic settings reading. */
  readSettings(): SettingsReading {
    return structuredClone(this.settings);
  }

  /** Changes one row in the synthetic table, including marking the write as possibly landed. */
  writeSetting(settingId: string, value: unknown): "confirmed" | "refused" | "unknown" {
    if (this.settings.status !== "current") return "refused";
    const row = this.settings.groups.flatMap((group) => group.rows).find((item) => item.identifier === settingId);
    if (!row) return "refused";
    row.rawValue = value;
    row.displayValue = String(value);
    row.changed = row.defaultValue !== undefined && value !== row.defaultValue;
    if (this.failNextSettingWriteAsUnknown) {
      this.failNextSettingWriteAsUnknown = false;
      return "unknown";
    }
    return "confirmed";
  }

  /** Simulates a value changed on the Floor after the player's page was drawn. */
  setSettingOnFloor(settingId: string, value: unknown): void {
    if (this.settings.status !== "current") return;
    const row = this.settings.groups.flatMap((group) => group.rows).find((item) => item.identifier === settingId);
    if (!row) return;
    row.rawValue = value;
    row.displayValue = String(value);
    row.changed = row.defaultValue !== undefined && value !== row.defaultValue;
  }
}
