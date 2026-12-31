// Builds the page's Levels state from the operation runtime without exposing worker internals.

import { undoView } from "../../domain/backend/live/levels/plan";
import type { LevelPresetRef, LevelView } from "../../domain/backend/live/levels/types";
import type { LevelsRuntime } from "./LevelsRuntime";

/** Implements the `sessionPreset` helper in the levels view module. */
function sessionPreset(runtime: LevelsRuntime): LevelPresetRef {
  const preset = runtime.session.state.preset;
  return { setlist: preset.setlist, preset: preset.number, name: preset.name };
}

/** Implements the `namAvailable` helper in the levels view module. */
function namAvailable(runtime: LevelsRuntime): boolean {
  try {
    return runtime.findNamInput() !== null;
  } catch {
    return false;
  }
}

/** Builds the level view. */
export function buildLevelView(runtime: LevelsRuntime): LevelView {
  const state = runtime.state;
  const data = runtime.store.load();
  const live = runtime.session.state;
  const names = live.snapshots;
  return {
    running: state.running,
    busy: state.running !== null,
    progress: state.progress,
    fraction: state.fraction,
    rows: state.rows.map((row) => ({ ...row, snapshots: [...row.snapshots], snapNames: [...row.snapNames] })),
    skipped: { ...state.skipped },
    message: state.message,
    error: state.error,
    current: {
      preset: sessionPreset(runtime),
      snapshot: (live.snapshot ?? 0) + 1,
      snapshots: names.map((name, index) => ({ number: index + 1, name })),
    },
    presets: runtime.session.presetNames.map((name, index) => [index, name] as [number, string]),
    undo: undoView(state.undo),
    guitars: data.guitars.map((guitar) => ({
      id: guitar.id,
      name: guitar.name,
      peak: guitar.peak,
      when: guitar.when,
    })),
    lastGuitar: data.last,
    nam: namAvailable(runtime),
    leveled: {},
  };
}
