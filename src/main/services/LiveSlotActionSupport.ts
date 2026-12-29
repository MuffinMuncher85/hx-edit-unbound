// Helpers shared by the Library page's slot, capture and version action modules.

import { PREVIEW_SLOT, VERSION_MODELS } from "../../domain/backend/live/liveSlots";
import { isVersionKey } from "../../domain/backend/library";
import type { SessionBlock } from "../../domain/backend/session/types";
import type { LiveSlotService } from "./LiveSlotService";

/** Returns the error text. */
export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Implements the `wholeSlot` helper in the live slot action support module. */
export function wholeSlot(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 128;
}

/** Implements the `numberSlots` helper in the live slot action support module. */
export function numberSlots(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((slot): slot is number => wholeSlot(slot) && slot < PREVIEW_SLOT))].sort(
    (left, right) => left - right,
  );
}

/** Implements the `blockSlots` helper in the live slot action support module. */
export function blockSlots(state: { blocks: SessionBlock[] }): Set<number> {
  const used = new Set<number>();
  for (const block of state.blocks) {
    if (wholeSlot(block.slot)) used.add(block.slot);
  }
  return used;
}

/** Implements the `captureIdentity` helper in the live slot action support module. */
export function captureIdentity(slots: LiveSlotService, value: unknown): string | null {
  if (typeof value !== "string" || !slots.entry(value)) return null;
  return value;
}

/** Implements the `versionSymbol` helper in the live slot action support module. */
export function versionSymbol(key: string): string {
  return key === "original" ? "HD2_AmpNAMLite" : (VERSION_MODELS[key] ?? "HD2_AmpNAMLite");
}

/** Implements the `versionChoice` helper in the live slot action support module. */
export function versionChoice(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value === "original" || isVersionKey(value) ? value : null;
}
