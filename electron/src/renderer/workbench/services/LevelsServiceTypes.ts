// Dependency and default types for the Levels workflow service.

import type { LevelPrefs } from "./LevelsTypes";
import type { WorkbenchViewState } from "../../../domain/workbench/chain/layout";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import type { LevelsViewModel } from "../view-models";

export interface LevelsServiceDeps {
  server: ServerSnapshot;
  view: () => WorkbenchViewState;
  setLevelsView: (view: LevelsViewModel | null) => void;
  ask: (name: string, value?: unknown) => void;
  confirm: (message: string, okLabel?: string, withInput?: boolean | string) => Promise<unknown>;
  toast: (text: string) => void;
  setView: (action: string, name?: string) => void;
  number3: (value: number) => string;
  setlistName: (index: number) => string;
  libraryRefresh: () => void;
  now?: () => number;
}

export const PER_SNAPSHOT = [7, 12] as const;
export const PER_PRESET = 4;
export const DEFAULT_PREFS: LevelPrefs = {
  metric: "lufs",
  target: "middle",
  custom: null,
  snapshots: "all",
  signal: "",
  offsets: {},
};
