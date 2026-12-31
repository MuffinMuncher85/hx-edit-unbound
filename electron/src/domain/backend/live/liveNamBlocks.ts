// Live-chain adapter for the shared NAM Full placement rules. It derives the current known block set from the
// loaded live catalog and excludes the block being replaced or moved before checking the target place.

import type { FirmwareCapabilityState, NamBlockSymbol } from "../../../shared/types/floorFirmware";
import type { SessionBlock } from "../session/types";
import { namPlacementBlocker } from "../firmware/namBlocks";

const NAM_SYMBOLS: readonly NamBlockSymbol[] = [
  "HD2_AmpNAMLite",
  "HD2_AmpNAMPedal",
  "HD2_AmpNAMLite16",
  "HD2_AmpNAMLite14",
  "HD2_AmpNAMA2Full",
  "HD2_AmpNAMEngine",
];

/** Whether a symbol is one of the NAM block kinds governed by Full placement rules. */
function isNamBlockSymbol(symbol: string): symbol is NamBlockSymbol {
  return (NAM_SYMBOLS as readonly string[]).includes(symbol);
}

/** Returns the capability state needed by the pure placement rule for the currently loaded model set. */
function stateFor(models: ReadonlySet<string>): FirmwareCapabilityState {
  return {
    status: "current",
    capabilities: {
      connectionId: "live",
      floorModel: "helix-floor",
      captureStore: { mode: "none", kinds: [] },
      namBlocks: NAM_SYMBOLS.filter((symbol) => models.has(symbol)).map((symbol) => ({ symbol, name: symbol })),
      settingsTable: { state: "absent" },
      metronome: false,
      capturedAt: "live",
    },
  };
}

/** Checks add/replace/move of a NAM block against Full's path, engine and neighbouring-block rules. */
export function liveNamPlacementBlocker(
  blocks: readonly SessionBlock[],
  models: ReadonlySet<string>,
  symbol: string,
  dsp: number,
  movingBlockId?: string,
): string | null {
  if (!isNamBlockSymbol(symbol)) return null;
  const others = blocks.filter((block) => block.id !== movingBlockId);
  const path1 = others.filter((block) => block.dsp === 0);
  const lite = new Set(["HD2_AmpNAMLite", "HD2_AmpNAMLite16", "HD2_AmpNAMLite14"]);
  return namPlacementBlocker(stateFor(models), symbol, {
    path: dsp === 0 ? 1 : 2,
    path2Empty: others.every((block) => block.dsp !== 1 || !String(block.id).startsWith("block")),
    otherFullOnPath1: path1.some((block) => block.model === "HD2_AmpNAMA2Full"),
    liteBesideFullOnPath1: path1.filter((block) => lite.has(block.model)).length,
    pedalBesideFullOnPath1: path1.some((block) => block.model === "HD2_AmpNAMPedal"),
  });
}
