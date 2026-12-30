// Firmware capability and NAM block DTOs shared by the live session, Main and renderer.
// A capability snapshot belongs to one connection; a historical record never enables a command by itself.

export type CaptureKind = "original" | "light16" | "light14" | "pedal" | "full";
export type NamBlockSymbol =
  | "HD2_AmpNAMLite"
  | "HD2_AmpNAMPedal"
  | "HD2_AmpNAMLite16"
  | "HD2_AmpNAMLite14"
  | "HD2_AmpNAMA2Full"
  | "HD2_AmpNAMEngine";
export type CaptureStoreMode = "none" | "full-only" | "all-kinds";
export type SettingsTableState = "valid" | "absent" | "old-known" | "invalid" | "newer" | "unavailable";
export type FirmwareModel = "helix-floor" | "helix-lt";

/** A NAM block the connected floor reports, with its optional reported DSP load. */
export interface FirmwareNamBlock {
  symbol: NamBlockSymbol;
  name: string;
  load?: number;
}

/** The capture-store capabilities reported for this connection. */
export interface FirmwareCaptureStore {
  mode: CaptureStoreMode;
  kinds: readonly CaptureKind[];
}

/** The settings table described by this firmware. */
export interface FirmwareSettingsTable {
  state: SettingsTableState;
  format?: number;
}

/** An immutable answer from the current floor connection. */
export interface FirmwareCapabilities {
  connectionId: string;
  floorModel: FirmwareModel;
  captureStore: FirmwareCaptureStore;
  namBlocks: readonly FirmwareNamBlock[];
  settingsTable: FirmwareSettingsTable;
  metronome: boolean;
  capturedAt: string;
}

/** Capability availability for a page: only the current variant can enable actions. */
export type FirmwareCapabilityState =
  | { status: "current"; capabilities: FirmwareCapabilities }
  | { status: "historical"; capabilities: FirmwareCapabilities; replacedAt: string }
  | { status: "unavailable"; reason: string }
  | { status: "malformed"; reason: string };

/** Whether the current connection may use the capture store for this kind. */
export function storeSupportsKind(state: FirmwareCapabilityState, kind: CaptureKind): boolean {
  if (state.status !== "current" || state.capabilities.captureStore.mode === "none") return false;
  return state.capabilities.captureStore.kinds.includes(kind);
}
