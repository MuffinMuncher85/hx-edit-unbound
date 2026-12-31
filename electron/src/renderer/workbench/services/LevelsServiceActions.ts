// The Levels actions that confirm with the player, then ask the backend to scan, apply, undo or record.

import { workbenchLevelChanges, workbenchLevelTarget } from "../../../domain/workbench";
import type { LevelPrefs, LevelingState } from "./LevelsTypes";
import type { LevelsServiceDeps } from "./LevelsServiceTypes";
import { levelChoice, levelEstimate, levelPlan } from "./LevelsServiceCalc";
import type { LevelUndo } from "./LevelsTypes";

export interface ScanRequest {
  deps: LevelsServiceDeps;
  presets: number[];
  leveling: LevelingState | null;
  prefs: LevelPrefs;
  signal: string;
  skipped: Set<number>;
}

/** Returns the scan message. */
function scanMessage(deps: LevelsServiceDeps, presets: number[], prefs: LevelPrefs): string {
  return (
    "Scan " +
    presets.length +
    (presets.length === 1 ? " preset" : " presets") +
    " (" +
    deps.number3(presets[0] as number) +
    " to " +
    deps.number3(presets[presets.length - 1] as number) +
    ")? Each one is loaded on the Floor in turn, so unsaved changes to the current preset are lost. " +
    levelEstimate(prefs, presets.length) +
    ". Nothing is changed or saved."
  );
}

/** Implements the `scanLevels` helper in the levels service actions module. */
export async function scanLevels(request: ScanRequest): Promise<void> {
  const { deps, presets, leveling, prefs, signal, skipped } = request;
  const now = leveling?.current?.preset?.preset ?? null;
  if (presets.some((n) => n !== now)) {
    const ok = await deps.confirm(scanMessage(deps, presets, prefs), "Scan");
    if (ok !== true) return;
  }
  skipped.clear();
  deps.ask("levels", {
    do: "levelScan",
    arg: JSON.stringify({
      presets,
      snapshots: prefs.snapshots === "all" ? "all" : Number(prefs.snapshots),
      signal: signal || null,
    }),
  });
}

/** Applies the message. */
function applyMessage(deps: LevelsServiceDeps, presets: number[]): string {
  return (
    "Change the output Level of " +
    presets.length +
    (presets.length === 1 ? " preset" : " presets") +
    " (" +
    presets.map(deps.number3).join(", ") +
    ") and save each one on the Floor? The old levels are kept, so Undo can put them back."
  );
}

/** Applies the levels. */
export async function applyLevels(
  deps: LevelsServiceDeps,
  leveling: LevelingState | null,
  prefs: LevelPrefs,
  skipped: Set<number>,
): Promise<void> {
  const choice = levelChoice(prefs, skipped);
  const plan = levelPlan(leveling, choice);
  const changes = workbenchLevelChanges(plan);
  const presets = Object.keys(changes).map(Number);
  const now = leveling?.current?.preset?.preset ?? null;
  if (!presets.length) return;
  if (presets.some((n) => n !== now)) {
    const ok = await deps.confirm(applyMessage(deps, presets), "Apply and save");
    if (ok !== true) return;
  }
  const target = workbenchLevelTarget((leveling && leveling.rows) || [], choice);
  deps.ask("levels", {
    do: "levelApply",
    arg: JSON.stringify({ changes, target: { value: target.value, metric: prefs.metric } }),
  });
}

/** Implements the `undoLevels` helper in the levels service actions module. */
export async function undoLevels(deps: LevelsServiceDeps, undo: LevelUndo | undefined): Promise<void> {
  if (!undo) return;
  if (undo.saved) {
    const ok = await deps.confirm(
      "Put the old output levels back on " +
        undo.presets.map(deps.number3).join(", ") +
        " and save those presets again?",
      "Undo",
    );
    if (ok !== true) return;
  }
  deps.ask("levels", { do: "levelUndo" });
}

/** Implements the `recordLevelGuitar` helper in the levels service actions module. */
export async function recordLevelGuitar(deps: LevelsServiceDeps, name: string, onConfirmed: () => void): Promise<void> {
  const typed = await deps.confirm(
    "Plug your guitar into the Floor’s guitar input and name it (optional), like “Strat · neck”. After a 3-2-1 countdown, play for " +
      "10 seconds the way you usually do: some chords and some single notes. Nobody hears it. Two seconds of it become the test signal, kept on this PC only. " +
      "A name you already have is recorded again.",
    "Record",
    name || "",
  );
  if (typed === false) return;
  onConfirmed();
  deps.ask("levels", { do: "levelGuitar", arg: String(typed).slice(0, 40) });
}
