// The Levels target axis: option list, tick positions and the value-to-pixel scale.

import type { LevelRow } from "./LevelsTypes";
import type { AxisScale, LevelsModelInput } from "./LevelsViewModelTypes";

export interface LevelAxis {
  scale: AxisScale;
  ticks: Array<{ text: string; left: number; target?: boolean }>;
  options: Array<[string, string]>;
}

/** Builds the level axis. */
export function buildLevelAxis(input: LevelsModelInput, rows: LevelRow[], target: { value: number | null }): LevelAxis {
  const presetsScanned = [...new Set(rows.map((row) => row.preset))];
  const options: Array<[string, string]> = [
    ["middle", "The middle of the scan"],
    ...presetsScanned.map((n): [string, string] => [
      "preset:" + n,
      "As loud as " + input.number3(n) + " " + ((rows.find((row) => row.preset === n) || {}).name || ""),
    ]),
    ["custom", "My own level"],
  ];
  const center = target.value != null ? target.value : average(rows, input.prefs.metric);
  const lo = Math.floor(center - 10);
  const hi = lo + 16;
  const scale: AxisScale = {
    target: target.value,
    /** Maps a level value to its percentage position on the axis. */
    x: (v) => Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100)),
  };
  const ticks: Array<{ text: string; left: number; target?: boolean }> = [lo, lo + 4, lo + 8, lo + 12, hi].map((v) => ({
    text: String(v),
    left: scale.x(v),
  }));
  if (target.value != null)
    ticks.push({
      text: "Target " + target.value.toFixed(1) + " " + input.unit,
      left: scale.x(target.value),
      target: true,
    });
  return { scale, ticks, options };
}

/** Implements the `average` helper in the levels view axis module. */
function average(rows: LevelRow[], metric: string): number {
  const values = rows.map((row) => row[metric as keyof LevelRow] as number).filter(Number.isFinite);
  return values.length ? values.reduce((a, b) => a + b) / values.length : -14;
}
