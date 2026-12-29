// Shared .hlx wire constants, result shapes and small numeric validators.

import type { ParamKind } from "./hlxModels";

export class HlxConvertError extends Error {
  /** Initializes the HlxConvertError instance and its dependencies. */
  constructor(message: string) {
    super(message);
    this.name = "HlxConvertError";
  }
}

export const HELIX_FLOOR_DEVICE = 0x210001;

export const K_GRID = 22;
export const K_KIND = 19;
export const K_BODY = 20;
export const K_MODEL_REF = 24;
export const K_MODEL = 25;
export const K_PAIRED_MODEL = 26;
export const K_TYPE_TAG = 9;
export const K_ENABLED = 10;
export const K_VALUES = 11;
export const K_PAIRED_VALUES = 12;
export const K_INLINE_MODEL = 8;
export const K_ATTACH = 13;
export const K_JUNCTION_MODEL = 8;
export const K_JUNCTION_SNAPSHOTS = 18;
export const K_SPLIT_BODY = 15;
export const K_JOIN_BODY = 17;
export const K_SNAPSHOT_SECTION = 10;
export const K_SNAPSHOTS = 10;
export const K_SNAPSHOT_VALID = 0;
export const K_SNAPSHOT_SLOTS = 3;
export const K_SNAPSHOT_NAME = 4;
export const K_SNAPSHOT_TEMPO = 5;
export const K_SNAPSHOT_NAMED = 14;
export const K_SETTINGS = 5;
export const K_TEMPO = 16;
export const K_VALUES_ARRAY = 4;
export const ENTRY_VALUES = 7;

export interface HlxPlanParam {
  index: number;
  value: number;
  kind: ParamKind | null;
}

export interface HlxPlanStep {
  block: number;
  model: number;
  paired: number | null;
  enabled: boolean;
  params: HlxPlanParam[];
}

export interface HlxPlan {
  name: string;
  steps: HlxPlanStep[];
  skipped: string[];
  warnings: string[];
}

export interface HlxSnapshot {
  name: string;
  tempo: number | null;
  valid: boolean;
  named: boolean;
  enabled: (boolean | null)[];
}

/** Returns the error text. */
export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Implements the `f32` helper in the HLX shared module. */
export function f32(value: number): number {
  const rounded = Math.fround(value);
  if (Number.isFinite(value) && !Number.isFinite(rounded)) {
    throw new HlxConvertError(`number is not representable as a 32-bit float: ${value}`);
  }
  return rounded;
}

/** Implements the `uint` helper in the HLX shared module. */
export function uint(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

/** Implements the `numberOrNull` helper in the HLX shared module. */
export function numberOrNull(value: unknown): number | null {
  if (typeof value === "boolean") return value ? 1.0 : 0.0;
  if (typeof value === "number") return f32(value);
  return null;
}

/** Reads the values. */
export function readValues(array: unknown): number[] {
  const values = array instanceof Map ? array.get(K_VALUES_ARRAY) : null;
  if (!Array.isArray(values)) return [];
  const out: number[] = [];
  for (const item of values) {
    const value = numberOrNull(item);
    if (value === null) throw new HlxConvertError("a parameter value is not numeric");
    out.push(value);
  }
  return out;
}

/** Implements the `whole` helper in the HLX shared module. */
export function whole(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}
