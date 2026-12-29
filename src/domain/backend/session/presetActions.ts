// Demo history and preset-value actions: undo/redo, rename and tempo.

import type { ServerMessage } from "../../../shared/protocol/messages";
import { isRecord } from "../catalog/catalogRecord";
import { clone, isFiniteNumber, isWholeNumber } from "./bytes";
import type { DemoContext, DemoPresetState, DemoAssignment, SnapshotValueRecord } from "./types";

type HistoryEntry = [DemoPresetState, SnapshotValueRecord[], Record<string, DemoAssignment>];

/** Implements the `historyStep` helper in the preset actions module. */
export function historyStep(ctx: DemoContext, undo: boolean): ServerMessage[] {
  const source: HistoryEntry[] = undo ? ctx.undoStack : ctx.redoStack;
  const target: HistoryEntry[] = undo ? ctx.redoStack : ctx.undoStack;
  if (source.length === 0) {
    return ctx.notice(undo ? "There is no demo change to undo." : "There is no demo change to redo.");
  }
  target.push([clone(ctx.state), clone(ctx.snapshotValues), clone(ctx.demoAssignments)]);
  const restored = source.pop();
  if (!restored) return ctx.messages();
  [ctx.state, ctx.snapshotValues, ctx.demoAssignments] = restored;
  const undoAt = Math.trunc(Number(ctx.state.undoAt ?? 0));
  ctx.state.undoAt = undo ? Math.max(0, undoAt - 1) : undoAt + 1;
  ctx.state.redo = ctx.redoStack.length > 0;
  ctx.syncSelected();
  return ctx.messages();
}

/** Implements the `renamePreset` helper in the preset actions module. */
function renamePreset(ctx: DemoContext, name: unknown): ServerMessage[] {
  if (typeof name !== "string" || !name.trim() || name.length > 40) {
    return ctx.notice("Invalid preset name (1–40 characters).");
  }
  ctx.beginEdit();
  const trimmed = name.trim();
  ctx.state.preset.name = trimmed;
  const number = ctx.state.preset.number;
  if (isWholeNumber(number) && number >= 0 && number < ctx.state.presets.length) {
    ctx.state.presets[number] = trimmed;
  }
  ctx.commitEdit();
  return ctx.messages();
}

/** Implements the `renameSnapshot` helper in the preset actions module. */
function renameSnapshot(ctx: DemoContext, value: Record<string, unknown>): ServerMessage[] {
  const index = value.index;
  const name = value.name;
  if (
    !isWholeNumber(index) ||
    index < 0 ||
    index >= ctx.state.snapshots.length ||
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 16
  ) {
    return ctx.notice("Invalid snapshot name.");
  }
  ctx.beginEdit();
  ctx.state.snapshots[index] = name.trim();
  ctx.commitEdit();
  return ctx.messages();
}

/** Implements the `renameAction` helper in the preset actions module. */
export function renameAction(ctx: DemoContext, value: unknown): ServerMessage[] {
  if (!isRecord(value)) return ctx.notice("Invalid rename.");
  if (value.what === "preset") return renamePreset(ctx, value.name);
  if (value.what === "snapshot") return renameSnapshot(ctx, value);
  return ctx.notice("Only preset and snapshot names can be changed in the demo.");
}

/** Implements the `tempoAction` helper in the preset actions module. */
export function tempoAction(ctx: DemoContext, value: unknown): ServerMessage[] {
  if (!isFiniteNumber(value) || value < 20 || value > 300) {
    return ctx.notice("Invalid tempo: use a value between 20 and 300 BPM.");
  }
  const tempo = Number(value);
  if (ctx.state.tempo === tempo) return ctx.messages();
  ctx.beginEdit();
  ctx.state.tempo = tempo;
  ctx.commitEdit();
  return ctx.messages();
}
