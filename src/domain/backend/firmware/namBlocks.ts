// Firmware-reported NAM block availability and Full's placement rules for live editing.

import type { FirmwareCapabilityState, NamBlockSymbol } from "../../../shared/types/floorFirmware";

/** Returns the blocks available in this connection, never the blocks from a previous firmware answer. */
export function availableNamBlocks(state: FirmwareCapabilityState): readonly NamBlockSymbol[] {
  return state.status === "current" ? state.capabilities.namBlocks.map((block) => block.symbol) : [];
}

/** Whether the current firmware lists one exact block. */
export function hasNamBlock(state: FirmwareCapabilityState, symbol: NamBlockSymbol): boolean {
  return availableNamBlocks(state).includes(symbol);
}

export interface NamBlockPlacement {
  path: 1 | 2;
  path2Empty: boolean;
  otherFullOnPath1: boolean;
  liteBesideFullOnPath1: number;
  pedalBesideFullOnPath1: boolean;
}

/** Explains why a NAM block may not be placed, or returns null when the known rules allow it. */
export function namPlacementBlocker(
  state: FirmwareCapabilityState,
  symbol: NamBlockSymbol,
  placement: NamBlockPlacement,
): string | null {
  if (!hasNamBlock(state, symbol)) return "This firmware does not report that NAM block.";
  if (symbol === "HD2_AmpNAMEngine") return "The NAM Full engine belongs to its Full block.";
  if (symbol === "HD2_AmpNAMA2Full") {
    if (placement.path !== 1) return "A NAM A2 Full goes only on path 1.";
    if (!placement.path2Empty) return "A NAM A2 Full needs path 2 empty.";
    if (placement.otherFullOnPath1) return "Only one NAM A2 Full can go on path 1.";
    return null;
  }
  if (!placement.otherFullOnPath1) return null;
  if (placement.path !== 1) return "Only a Lite NAM block can sit beside a NAM A2 Full on path 1.";
  if (symbol === "HD2_AmpNAMLite16" || symbol === "HD2_AmpNAMLite14" || symbol === "HD2_AmpNAMLite") {
    if (placement.liteBesideFullOnPath1 > 0) return "Only one Lite NAM block goes beside a NAM A2 Full on path 1.";
    return null;
  }
  if (symbol === "HD2_AmpNAMPedal")
    return placement.pedalBesideFullOnPath1 ? null : "A NAM Pedal does not go beside a NAM A2 Full on path 1.";
  if (!["HD2_AmpNAMLite", "HD2_AmpNAMLite16", "HD2_AmpNAMLite14", "HD2_AmpNAMPedal"].includes(symbol))
    return "That block cannot be added here.";
  return null;
}

/** Names every block the firmware reported; useful for the catalog filter without exposing unavailable rows. */
export function namBlockNames(state: FirmwareCapabilityState): string[] {
  if (state.status !== "current") return [];
  return state.capabilities.namBlocks.map((block) => block.name);
}
