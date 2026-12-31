// Pure Levels calculations: signal choice, plan rows, estimate text and the range presets.

import { workbenchLevelPlan } from "../../../domain/workbench";
import type { LevelChoice } from "../../../domain/workbench/levels/levels";
import { PER_PRESET, PER_SNAPSHOT } from "./LevelsServiceTypes";
import type { LevelPlanRow, LevelPrefs, LevelingState } from "./LevelsTypes";

/** Implements the `levelChoice` helper in the levels service calc module. */
export function levelChoice(prefs: LevelPrefs, skipped: Set<number>): LevelChoice {
  return { ...prefs, skipped: [...skipped] };
}

/** Implements the `levelPlan` helper in the levels service calc module. */
export function levelPlan(leveling: LevelingState | null, choice: LevelChoice): LevelPlanRow[] {
  return workbenchLevelPlan((leveling && leveling.rows) || [], choice);
}

/** Implements the `levelSignal` helper in the levels service calc module. */
export function levelSignal(leveling: LevelingState | null, prefs: LevelPrefs): string {
  const guitars = (leveling && leveling.guitars) || [];
  const nam = !!(leveling && leveling.nam);
  const choice = prefs.signal;
  if (choice === "nam" && nam) return "nam";
  if (guitars.some((g) => g.id === choice)) return choice;
  const last = guitars.length ? guitars[guitars.length - 1]?.id : undefined;
  return (leveling && leveling.lastGuitar) || last || (nam ? "nam" : "");
}

/** Implements the `levelReady` helper in the levels service calc module. */
export function levelReady(leveling: LevelingState | null, signal: string): boolean {
  return signal === "nam"
    ? !!(leveling && leveling.nam)
    : ((leveling && leveling.guitars) || []).some((g) => g.id === signal);
}

/** Implements the `levelUnit` helper in the levels service calc module. */
export function levelUnit(prefs: LevelPrefs): string {
  return prefs.metric === "peak" ? "dBFS" : "LUFS";
}

/** Implements the `levelMinutes` helper in the levels service calc module. */
function levelMinutes(seconds: number): string {
  if (seconds < 55) return Math.max(5, Math.round(seconds / 5) * 5) + " s";
  const halves = Math.max(2, Math.round(seconds / 30));
  const whole = Math.floor(halves / 2);
  if (seconds > 600) return Math.round(seconds / 60) + " min";
  return (whole ? String(whole) : "") + (halves % 2 ? "½" : "") + " min";
}

/** Implements the `levelEstimate` helper in the levels service calc module. */
export function levelEstimate(prefs: LevelPrefs, presets: number): string {
  const count = prefs.snapshots === "all" ? 8 : Number(prefs.snapshots);
  const a = levelMinutes(presets * (PER_PRESET + count * PER_SNAPSHOT[0]));
  const b = levelMinutes(presets * (PER_PRESET + count * PER_SNAPSHOT[1]));
  return (
    "About " +
    (a === b ? a : a.endsWith(" min") && b.endsWith(" min") ? a.replace(" min", "") + " to " + b : a + " to " + b)
  );
}

/** Implements the `levelRangePresets` helper in the levels service calc module. */
export function levelRangePresets(scope: string, from: number | null, to: number | null, full: boolean): number[] {
  if (scope !== "range" || !full) return [];
  let low = Number(from);
  let high = Number(to);
  if (!Number.isInteger(low) || !Number.isInteger(high)) return [];
  low = Math.max(0, Math.min(127, low));
  high = Math.max(0, Math.min(127, high));
  if (high < low) [low, high] = [high, low];
  return Array.from({ length: high - low + 1 }, (_, i) => low + i);
}
