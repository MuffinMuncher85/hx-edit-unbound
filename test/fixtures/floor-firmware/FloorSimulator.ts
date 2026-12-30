// Offline Floor profiles used by firmware tests. Nothing here opens USB or reads player data.
// Failure switches make a write report "unknown" so callers must read back before retrying.

import type {
  CaptureKind,
  FirmwareCapabilities,
  FirmwareCapabilityState,
  FirmwareNamBlock,
} from "../../../src/shared/types/floorFirmware";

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

/** A tiny in-memory capture store for placement and failure-path tests. */
export class FloorSimulator {
  readonly capabilities: FirmwareCapabilities;
  store = new Map<number, SimulatedStoreEntry>();
  listUnreadable = false;
  failNextWriteAsUnknown = false;

  constructor(name: FirmwareProfileName) {
    this.capabilities = profileCapabilities(name);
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
}
