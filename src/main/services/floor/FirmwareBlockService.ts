// Resolves a capture version to the live NAM block that plays it and the storage destination required by the
// current firmware answer. The service never guesses from a remembered profile or writes by itself.

import { capabilitiesFromFloorIdentity } from "../../../domain/backend/firmware/capabilities";
import { requiredCaptureStorage } from "../../../domain/backend/firmware/capturePlacement";
import type { LiveEditor } from "../../../domain/backend/live";
import { textKeys } from "../../../domain/backend/live/liveResources";
import type { CaptureKind, FirmwareCapabilityState, NamBlockSymbol } from "../../../shared/types/floorFirmware";

export type CaptureBlockApplication =
  | {
      ok: true;
      symbol: NamBlockSymbol;
      placement: "store" | "ir-slot";
      blockName: string;
      load?: number;
    }
  | { ok: false; reason: string };

/** Reads the current connection's capabilities from the editor's identify reply. */
export function capabilitiesForEditor(
  editor: LiveEditor,
  connectionId: string,
  capturedAt = new Date().toISOString(),
): FirmwareCapabilityState {
  return capabilitiesFromFloorIdentity(textKeys(editor.info()), {
    connectionId,
    floorModel: editor.port?.link?.product === 0x424a ? "helix-lt" : "helix-floor",
    capturedAt,
  });
}

/** Maps a capture version to the firmware block type that plays it. */
export function captureBlockSymbol(kind: CaptureKind): NamBlockSymbol | null {
  if (kind === "original") return "HD2_AmpNAMLite";
  if (kind === "light16") return "HD2_AmpNAMLite16";
  if (kind === "light14") return "HD2_AmpNAMLite14";
  if (kind === "pedal") return "HD2_AmpNAMPedal";
  if (kind === "full") return "HD2_AmpNAMA2Full";
  return null;
}

/** Maps a library version key to its capture kind. */
export function captureKindForVersionKey(key: string): CaptureKind | null {
  if (key === "original") return "original";
  if (key === "light16") return "light16";
  if (key === "light14") return "light14";
  if (key === "pedal") return "pedal";
  if (key === "full") return "full";
  return null;
}

/** Resolves the block and required storage for one capture version against a capability source. */
export class FirmwareBlockService {
  constructor(private readonly capabilities: () => FirmwareCapabilityState) {}

  /** Returns the block and only the storage the current firmware allows, or the player-facing refusal. */
  application(kind: CaptureKind): CaptureBlockApplication {
    const state = this.capabilities();
    if (state.status !== "current") {
      return {
        ok: false,
        reason: state.status === "historical" ? "The Floor must be identified again." : state.reason,
      };
    }
    const symbol = captureBlockSymbol(kind);
    if (!symbol) return { ok: false, reason: "That capture version has no NAM block." };
    const block = state.capabilities.namBlocks.find((model) => model.symbol === symbol);
    if (!block) return { ok: false, reason: "This firmware does not report a NAM block for that version." };
    const storage = requiredCaptureStorage(state, kind);
    if (storage.kind === "blocked") return { ok: false, reason: storage.reason ?? "This capture cannot be placed." };
    return {
      ok: true,
      symbol,
      placement: storage.kind,
      blockName: block.name,
      ...(block.load === undefined ? {} : { load: block.load }),
    };
  }
}
