// Capability-driven NAM block rows for the live picker: names and costs come from the current identify reply, and a
// block this connection does not report is shown with the refusal reason instead of being silently offered.

import { availableNamBlocks } from "../../../domain/backend/firmware/namBlocks";
import type { FirmwareCapabilityState, NamBlockSymbol } from "../../../shared/types/floorFirmware";
import { NAM_ENGINES } from "../../../domain/backend/catalog/namCatalog";

export interface NamBlockPickerRow {
  symbol: string;
  name: string;
  load: number;
}

/** Lists only the NAM blocks and their DSP costs reported by the current Floor connection. */
export function namBlockPickerRows(state: FirmwareCapabilityState): NamBlockPickerRow[] {
  if (state.status !== "current") return [];
  return state.capabilities.namBlocks.map((block) => ({
    symbol: block.symbol,
    name: block.name,
    load: block.load ?? 0,
  }));
}

/** Returns the reason a live picker row is unavailable, or null when it is offered or not a NAM model. */
export function namBlockPickBlocker(state: FirmwareCapabilityState, symbol: string): string | null {
  if (state.status !== "current" || !NAM_ENGINES.includes(symbol)) return null;
  return availableNamBlocks(state).includes(symbol as NamBlockSymbol)
    ? null
    : "This firmware does not report that NAM block.";
}
