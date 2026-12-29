// Level apply and Undo Last: change only final output Levels, persist one undo record, save every
// preset when Apply spans more than one, and report refused saves instead of claiming success.

import { applyTargetReason, finalOutputs } from "../../domain/backend/live/levels/analysis";
import { applyRows, parseTrims, trimValue, undoRows } from "../../domain/backend/live/levels/plan";
import {
  gainRows,
  outputGain,
  restoreOutputController,
  setCurrentOutputGain,
  setSnapshotGain,
  snapshotGainPlace,
} from "../../domain/backend/live/levels/routing";
import type { LevelPresetRef, LevelUndoPreset, LevelUndoRecord } from "../../domain/backend/live/levels/types";
import { LevelError } from "../../domain/backend/live/levels/types";
import { errorText } from "./LiveOptimizeShared";
import type { LevelsRuntime } from "./LevelsRuntime";
import { pad3 } from "./LevelsSources";

export interface LevelChange {
  number: number;
  trims: Record<number, number>;
}

/** Runs the apply. */
export async function runApply(runtime: LevelsRuntime, changes: LevelChange[], saved: boolean): Promise<void> {
  const original = runtime.session.presetRef();
  const startSnapshot = runtime.session.snapshotIndex;
  const undoPresets: LevelUndoPreset[] = [];
  try {
    await applyAllPresets(runtime, changes, saved, original, undoPresets);
    runtime.state.message =
      (runtime.state.cancelRequested ? "Cancelled after applying some presets. " : "Applied the output levels.") +
      (saved ? " The changed presets were saved." : "");
  } catch (error) {
    runtime.trace(`floor live: Level apply error:\n${errorText(error)}`);
    runtime.state.error = errorText(error);
    runtime.state.message = `Apply stopped: ${runtime.state.error}`;
  } finally {
    restoreApply(runtime, original, startSnapshot, saved);
    runtime.state.progress = "";
    runtime.state.fraction = null;
  }
}

/** Applies the all presets. */
async function applyAllPresets(
  runtime: LevelsRuntime,
  changes: LevelChange[],
  saved: boolean,
  original: LevelPresetRef,
  undoPresets: LevelUndoPreset[],
): Promise<void> {
  for (const change of changes) {
    if (runtime.state.cancelRequested) break;
    await applyPreset(runtime, change, saved, original, undoPresets);
  }
}

/** Applies the preset. */
async function applyPreset(
  runtime: LevelsRuntime,
  change: LevelChange,
  saved: boolean,
  original: LevelPresetRef,
  undoPresets: LevelUndoPreset[],
): Promise<void> {
  if (runtime.session.state.preset.setlist !== original.setlist) {
    throw new LevelError("A different setlist is loaded now; nothing more was changed.");
  }
  if (runtime.session.presetRef().preset !== change.number) {
    runtime.session.loadPreset(change.number, original.setlist);
  }
  const target = applyTargetReason(runtime.session.state);
  if (target) throw new LevelError(target);
  const preset = runtime.session.presetRef();
  const trims = parseTrims(change.trims);
  if (!trims) return;
  const count = Math.max(1, runtime.session.state.snapshots.length);
  const current = runtime.session.snapshotIndex;
  const previous = runtime.session.blob;
  const outputs = applyOutputs(runtime, trims, count, current);
  runtime.session.commit(previous);
  runtime.session.adopt(runtime.session.blob);
  saveApplied(runtime, saved);
  undoPresets.push({ preset, outputs });
  runtime.state.rows = applyRows(runtime.state.rows, change.number, trims);
  runtime.state.undo = { saved, when: runtime.now().toISOString(), presets: [...undoPresets] };
  await runtime.undoStore
    .save(runtime.state.undo)
    .catch((error) => runtime.trace(`floor live: Level undo save: ${errorText(error)}`));
  runtime.state.progress = `Applied to ${pad3(change.number)} ${preset.name}.`;
  runtime.notify();
}

/** Saves the applied. */
function saveApplied(runtime: LevelsRuntime, saved: boolean): void {
  if (!saved) return;
  const refused = runtime.session.save();
  if (refused) throw new LevelError(refused);
}

/** Applies the outputs. */
function applyOutputs(
  runtime: LevelsRuntime,
  trims: Record<number, number>,
  snapshotCount: number,
  currentSnapshot: number,
): LevelUndoPreset["outputs"] {
  const outputs: LevelUndoPreset["outputs"] = [];
  for (const dsp of finalOutputs(runtime.session.state)) {
    const current = outputGain(runtime.session.state, dsp);
    if (current === null) throw new LevelError(`Could not read the output level of path ${dsp + 1}.`);
    const { place, added } = snapshotGainPlace(
      runtime.session.sections,
      dsp,
      snapshotCount,
      current,
      runtime.session.outputParams(),
    );
    const old = gainRows(runtime.session.sections, place, snapshotCount, current);
    outputs.push({ dsp, place, added, old, current });
    applyTrims(runtime, trims, { dsp, place, old, current, currentSnapshot, snapshotCount });
  }
  return outputs;
}

interface TrimTarget {
  dsp: number;
  place: number;
  old: number[];
  current: number;
  currentSnapshot: number;
  snapshotCount: number;
}

/** Applies the trims. */
function applyTrims(runtime: LevelsRuntime, trims: Record<number, number>, target: TrimTarget): void {
  for (let snapshot = 1; snapshot <= target.snapshotCount; snapshot++) {
    const change = trims[snapshot];
    if (change === undefined) continue;
    const value = trimValue(target.old[snapshot - 1] ?? target.current, change);
    if (value === null) continue;
    setSnapshotGain(runtime.session.sections, snapshot - 1, target.place, value);
    if (snapshot - 1 === target.currentSnapshot) {
      setCurrentOutputGain(runtime.session.sections, target.dsp, value);
    }
  }
}

/** Restores the apply. */
function restoreApply(runtime: LevelsRuntime, original: LevelPresetRef, startSnapshot: number, saved: boolean): void {
  try {
    const now = runtime.session.presetRef();
    if (now.preset !== original.preset || now.setlist !== original.setlist) {
      runtime.session.loadPreset(original.preset, original.setlist);
    }
    if (!saved) runtime.session.switchSnapshot(startSnapshot);
    runtime.session.refresh();
  } catch (error) {
    runtime.trace(`floor live: Level apply restore: ${errorText(error)}`);
  }
}

/** Runs the undo. */
export async function runUndo(runtime: LevelsRuntime, record: LevelUndoRecord): Promise<void> {
  try {
    undoAllPresets(runtime, record);
    if (runtime.state.cancelRequested) {
      runtime.state.message = "Undo cancelled; the remaining old values are still remembered.";
      return;
    }
    runtime.state.undo = null;
    await runtime.undoStore.save(null);
    runtime.state.message = "Put the old output levels back.";
  } catch (error) {
    runtime.state.error = errorText(error);
    runtime.state.message = `Undo stopped: ${runtime.state.error}`;
  } finally {
    runtime.state.progress = "";
    runtime.state.fraction = null;
  }
}

/** Implements the `undoAllPresets` helper in the levels apply operation module. */
function undoAllPresets(runtime: LevelsRuntime, record: LevelUndoRecord): void {
  for (const preset of record.presets) {
    if (runtime.state.cancelRequested) break;
    undoPreset(runtime, record, preset);
  }
}

/** Implements the `undoPreset` helper in the levels apply operation module. */
function undoPreset(runtime: LevelsRuntime, record: LevelUndoRecord, preset: LevelUndoPreset): void {
  if (runtime.session.state.preset.setlist !== preset.preset.setlist) {
    throw new LevelError("A different setlist is loaded now; nothing more was changed.");
  }
  if (runtime.session.presetRef().preset !== preset.preset.preset) {
    runtime.session.loadPreset(preset.preset.preset, preset.preset.setlist);
  }
  const previous = runtime.session.blob;
  const snapshotCount = Math.max(1, runtime.session.state.snapshots.length);
  const current = runtime.session.snapshotIndex;
  for (const output of preset.outputs) {
    restoreOutput(runtime, output, snapshotCount, current);
  }
  runtime.session.commit(previous);
  runtime.session.adopt(runtime.session.blob);
  if (record.saved) {
    const refused = runtime.session.save();
    if (refused) throw new LevelError(refused);
  }
  runtime.state.rows = undoRows(runtime.state.rows, preset.preset.preset);
  runtime.state.progress = `Undid ${pad3(preset.preset.preset)}.`;
  runtime.notify();
}

/** Restores the output. */
function restoreOutput(
  runtime: LevelsRuntime,
  output: LevelUndoPreset["outputs"][number],
  snapshotCount: number,
  current: number,
): void {
  for (let index = 0; index < snapshotCount; index++) {
    const old = output.old[index];
    if (old === undefined) continue;
    setSnapshotGain(runtime.session.sections, index, output.place, old);
  }
  if (output.added) {
    restoreOutputController(runtime.session.sections, output.dsp, runtime.session.outputParams());
  }
  if (output.old.length) {
    setCurrentOutputGain(runtime.session.sections, output.dsp, output.old[current] ?? output.old[0]!);
  }
}
