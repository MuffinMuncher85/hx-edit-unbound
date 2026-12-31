// Types shared by the Levels view-model builders.

import type { LevelingState, LevelPrefs } from "./LevelsTypes";

export interface LevelsModelInput {
  full: boolean;
  leveling: LevelingState | null;
  levelText: string;
  levelBusy: boolean;
  prefs: LevelPrefs;
  scope: string;
  from: number | null;
  to: number | null;
  presets: number[];
  skipped: Set<number>;
  ready: boolean;
  signal: string;
  unit: string;
  running: string | null;
  estimate: (count: number) => string;
  stateSetlist: number | null | undefined;
  number3: (value: number) => string;
  setlistName: (index: number) => string;
}

export interface AxisScale {
  target: number | null | undefined;
  x: (value: number) => number;
}
