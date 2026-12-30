// Removal guard for captures known to loaded/opened presets. Other presets are explicitly not claimed safe.

export interface KnownCaptureUse {
  presetName: string;
  loaded: boolean;
  storage: "store" | "ir-slot";
  numbers: readonly number[];
}

export interface CaptureRemovalDecision {
  allowed: boolean;
  usedBy: readonly string[];
  reason?: string;
}

/** Refuses a removal known to affect a preset; an empty known-use list is not proof about unopened presets. */
export function captureRemoval(
  entry: { number: number; storage: "store" | "ir-slot" },
  uses: readonly KnownCaptureUse[],
): CaptureRemovalDecision {
  const usedBy = uses
    .filter((use) => use.storage === entry.storage && use.numbers.includes(entry.number))
    .map((use) => use.presetName);
  if (usedBy.length === 0) return { allowed: true, usedBy: [] };
  return { allowed: false, usedBy, reason: `Used by ${usedBy.join(", ")}. Change those presets before removing it.` };
}
