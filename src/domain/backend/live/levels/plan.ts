// Pure Level apply/undo arithmetic and row projections. USB and file side effects stay in the worker.

import type { LevelRow, LevelUndoOutput, LevelUndoPreset, LevelUndoRecord, LevelUndoView } from "./types";
import { clampTrim } from "./routing";

export const MAX_TRIM = 12;

/** Implements the `validPresetNumbers` helper in the plan module. */
export function validPresetNumbers(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (number): number is number => typeof number === "number" && Number.isInteger(number) && number >= 0 && number < 128,
  );
}

/** Return the new output Level for a trim, or null when the trim is invalid or outside the supported range. */
export function trimValue(level: number, change: number): number | null {
  if (!Number.isFinite(change) || Math.abs(change) > MAX_TRIM) return null;
  return clampTrim(level, change);
}

/** Parses the trims. */
export function parseTrims(value: unknown): Record<number, number> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const out: Record<number, number> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const snapshot = Number(key);
    if (!Number.isInteger(snapshot) || snapshot < 1 || typeof raw !== "number" || !Number.isFinite(raw)) continue;
    out[snapshot] = raw;
  }
  return out;
}

/** Applies the rows. */
export function applyRows(rows: LevelRow[], preset: number, trims: Record<number, number>): LevelRow[] {
  return rows.map((row) => {
    if (row.preset !== preset) return row;
    const change = trims[row.snapshot];
    if (change === undefined || !Number.isFinite(row.lufs)) return row;
    const next: LevelRow = { ...row, lufs: round((row.lufs as number) + change, 2) };
    if (Number.isFinite(row.peak)) next.peak = round((row.peak as number) + change, 2);
    if (Number.isFinite(row.level)) next.level = round((row.level as number) + change, 1);
    next.applied = round((row.applied ?? 0) + change, 1) || null;
    return next;
  });
}

/** Implements the `undoRows` helper in the plan module. */
export function undoRows(rows: LevelRow[], preset: number): LevelRow[] {
  return rows.map((row) => {
    if (row.preset !== preset || !row.applied) return row;
    const back = row.applied;
    const next: LevelRow = { ...row };
    if (Number.isFinite(row.lufs)) next.lufs = round((row.lufs as number) - back, 2);
    if (Number.isFinite(row.peak)) next.peak = round((row.peak as number) - back, 2);
    if (Number.isFinite(row.level)) next.level = round((row.level as number) - back, 1);
    delete next.applied;
    return next;
  });
}

/** Returns the undo view. */
export function undoView(record: LevelUndoRecord | null): LevelUndoView | null {
  if (!record) return null;
  return {
    presets: record.presets.map((preset) => preset.preset.preset),
    saved: record.saved,
    when: record.when,
  };
}

export interface RawUndoPreset {
  preset?: { setlist?: number; preset?: number; name?: string };
  outputs?: Record<string, { place?: number; added?: boolean; old?: number[]; current?: number }> | unknown[];
  saved?: boolean;
}

/** Accept both the Python record (outputs keyed by DSP) and the new array shape. */
export function normalizeUndoRecord(value: unknown): LevelUndoRecord | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const raw = value as { saved?: unknown; when?: unknown; presets?: RawUndoPreset[] };
  if (!Array.isArray(raw.presets)) return null;
  return {
    saved: raw.saved === true,
    when: typeof raw.when === "string" ? raw.when : new Date(0).toISOString(),
    presets: raw.presets.flatMap((item) => normalizePreset(item)),
  };
}

/** Normalizes the preset. */
function normalizePreset(item: RawUndoPreset): LevelUndoPreset[] {
  const ref = item.preset;
  if (!ref || typeof ref.preset !== "number") return [];
  return [
    {
      preset: {
        setlist: typeof ref.setlist === "number" ? ref.setlist : 0,
        preset: ref.preset,
        name: typeof ref.name === "string" ? ref.name : "",
      },
      outputs: normalizeOutputs(item.outputs),
    },
  ];
}

/** Normalizes the outputs. */
function normalizeOutputs(value: RawUndoPreset["outputs"]): LevelUndoOutput[] {
  if (Array.isArray(value)) return value.flatMap((output) => normalizeOutput(output, null));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, output]) => normalizeOutput(output, Number(key)));
  }
  return [];
}

/** Normalizes the output. */
function normalizeOutput(value: unknown, dsp: number | null): LevelUndoOutput[] {
  if (typeof value !== "object" || value === null) return [];
  const row = value as { dsp?: unknown; place?: unknown; added?: unknown; old?: unknown; current?: unknown };
  const found = typeof row.dsp === "number" ? row.dsp : dsp;
  if (found === null || !Number.isInteger(found) || typeof row.place !== "number") return [];
  return [
    {
      dsp: found,
      place: row.place,
      added: row.added === true,
      old: Array.isArray(row.old) ? row.old.filter((n): n is number => typeof n === "number") : [],
      current: typeof row.current === "number" ? row.current : 0,
    },
  ];
}

/** Implements the `round` helper in the plan module. */
export function round(value: number, places: number): number {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale + 0;
}
