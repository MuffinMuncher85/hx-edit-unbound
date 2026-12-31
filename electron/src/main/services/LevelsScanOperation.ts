// Level scan orchestration: load each preset, route USB measurement paths, measure each snapshot
// through the NAM worker and always restore the unit's original edit buffer and history.

import type { NamMeasureOutput } from "../../domain/backend/nam";
import type { CurrentPreset } from "../../domain/backend/usb/editor";
import type { LevelPresetRef, LevelRow, LevelSource } from "../../domain/backend/live/levels/types";
import { LevelError } from "../../domain/backend/live/levels/types";
import { snapshotNumbers } from "../../domain/backend/live/levels/analysis";
import { installMeasuringRoutes, outputGain } from "../../domain/backend/live/levels/routing";
import { errorText } from "./LiveOptimizeShared";
import { LevelsRuntime } from "./LevelsRuntime";
import { pad3, scanRow } from "./LevelsSources";

interface ScanContext {
  runtime: LevelsRuntime;
  source: LevelSource;
  ordered: number[];
  original: LevelPresetRef;
  rows: LevelRow[];
  total: number;
}

interface ScanStart {
  original: LevelPresetRef;
  blob: Uint8Array;
  snapshot: number;
  current: CurrentPreset;
  undo: Uint8Array[];
  redo: Uint8Array[];
  ordered: number[];
  rows: LevelRow[];
}

/** Runs the scan. */
export async function runScan(
  runtime: LevelsRuntime,
  numbers: number[],
  snapshots: "all" | number,
  source: LevelSource,
): Promise<void> {
  const start = beginScan(runtime, numbers);
  try {
    const context: ScanContext = {
      runtime,
      source,
      ordered: start.ordered,
      original: start.original,
      rows: start.rows,
      total: Math.max(1, start.ordered.length),
    };
    await scanPresets(context, snapshots);
    runtime.state.rows = start.rows;
    runtime.state.skipped = {};
    runtime.state.message = runtime.state.cancelRequested
      ? "Cancelled; the presets were put back as they were. Nothing was saved."
      : `Measured ${start.rows.length} snapshot(s). Check the levels, then Apply; nothing has been changed yet.`;
  } catch (error) {
    runtime.trace(`floor live: Level scan error:\n${errorText(error)}`);
    runtime.state.error = errorText(error);
    runtime.state.message = `Scan stopped: ${runtime.state.error}`;
  } finally {
    await restoreScan(runtime, start.original, start.blob, start.snapshot, start.current, start.undo, start.redo);
    runtime.state.progress = "";
    runtime.state.fraction = null;
  }
}

/** Implements the `beginScan` helper in the levels scan operation module. */
function beginScan(runtime: LevelsRuntime, numbers: number[]): ScanStart {
  const original = runtime.session.presetRef();
  return {
    original,
    blob: runtime.session.blob,
    snapshot: runtime.session.snapshotIndex,
    current: { ...runtime.session.currentPreset },
    undo: [...runtime.session.undoBlobs],
    redo: [...runtime.session.redoBlobs],
    ordered: [...new Set(numbers)].sort(
      (left, right) => Number(left === original.preset) - Number(right === original.preset),
    ),
    rows: [],
  };
}

/** Implements the `scanPresets` helper in the levels scan operation module. */
async function scanPresets(context: ScanContext, snapshots: "all" | number): Promise<void> {
  for (const number of context.ordered) {
    if (context.runtime.state.cancelRequested) break;
    await scanPreset(context, number, snapshots);
  }
}

/** Implements the `scanPreset` helper in the levels scan operation module. */
async function scanPreset(context: ScanContext, number: number, snapshots: "all" | number): Promise<void> {
  const { runtime, original } = context;
  if (runtime.session.presetRef().preset !== number || runtime.session.presetRef().setlist !== original.setlist) {
    runtime.session.loadPreset(number, original.setlist);
  }
  const state = runtime.session.state;
  const names = state.snapshots;
  const wanted = snapshotNumbers(Math.max(1, names.length), snapshots);
  const outputs = installMeasuringRoutes(runtime.session.sections, state);
  runtime.session.commit(runtime.session.blob);
  runtime.session.refresh();
  for (const snapshot of wanted) {
    if (runtime.state.cancelRequested) break;
    await scanSnapshot(context, { number, names, snapshot, outputs });
  }
}

interface SnapshotScan {
  number: number;
  names: string[];
  snapshot: number;
  outputs: number[];
}

/** Implements the `scanSnapshot` helper in the levels scan operation module. */
async function scanSnapshot(context: ScanContext, scan: SnapshotScan): Promise<void> {
  const { runtime, source, rows, ordered } = context;
  const preset = { ...runtime.session.state.preset };
  const name = scan.names[scan.snapshot - 1] ?? `Snapshot ${scan.snapshot}`;
  runtime.state.progress = `Measuring ${pad3(scan.number)} ${preset.name}, ${name}…`;
  runtime.state.fraction = Math.min(1, rows.length / Math.max(1, ordered.length * scan.outputs.length));
  runtime.notify();
  runtime.session.switchSnapshot(scan.snapshot - 1);
  await runtime.sleep(350);
  const gain = scan.outputs.map((dsp) => outputGain(runtime.session.state, dsp)).find((value) => value !== null);
  const result = await measure(runtime, source);
  if (runtime.state.cancelRequested) return;
  rows.push(scanRow(scan.number, preset.setlist, preset.name, scan.snapshot, name, result, gain ?? null));
}

/** Implements the `measure` operation. */
async function measure(runtime: LevelsRuntime, source: LevelSource): Promise<NamMeasureOutput> {
  const processor = runtime.processor;
  if (!processor) throw new LevelError("The NAM audio worker is not available.");
  runtime.state.jobId = runtime.nextJobId("level-measure");
  try {
    return await processor.measure(
      {
        diPath: source.path,
        start: source.start,
        ...(source.seconds !== null ? { seconds: source.seconds } : {}),
        ...(source.peak !== null ? { peak: source.peak } : {}),
      },
      { jobId: runtime.state.jobId },
    );
  } finally {
    runtime.state.jobId = "";
  }
}

/** Restores the scan. */
async function restoreScan(
  runtime: LevelsRuntime,
  original: LevelPresetRef,
  startBlob: Uint8Array,
  startSnapshot: number,
  startCurrent: CurrentPreset,
  startUndo: Uint8Array[],
  startRedo: Uint8Array[],
): Promise<void> {
  try {
    const now = runtime.session.presetRef();
    if (now.preset !== original.preset || now.setlist !== original.setlist) {
      runtime.session.loadPreset(original.preset, original.setlist);
    }
    runtime.session.setEditBuffer(startBlob);
    runtime.session.adopt(startBlob);
    runtime.session.setCurrentPreset({ ...startCurrent });
    runtime.session.switchSnapshot(startSnapshot);
    runtime.session.undoBlobs.splice(0, runtime.session.undoBlobs.length, ...startUndo);
    runtime.session.redoBlobs.splice(0, runtime.session.redoBlobs.length, ...startRedo);
    runtime.session.refresh();
  } catch (error) {
    runtime.trace(`floor live: Level scan restore: ${errorText(error)}`);
    const detail = `Could not put the routing back: ${errorText(error)}`;
    runtime.state.error = runtime.state.error ?? detail;
    runtime.state.message = runtime.state.message ? `${runtime.state.message} ${detail}` : detail;
  }
}
