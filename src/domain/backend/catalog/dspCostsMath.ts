// Pure DSP-cost helpers from dsp_costs.py: firmware identities, meter readings, model counts and the
// bounded/held measurement rules. The stateful measurement lives in dspCosts.ts.

import { isRecord, type UnknownRecord } from "./catalogRecord";
import { NAM_ENGINES } from "./namCatalog";

export const SETTLE = 5.0;
export const GIVE_UP = 30.0;
export const LOST_QUIET = 30.0;
export const AGREE = 1.0;
export const DEVICE_ERRORS: readonly string[] = ["-8212"];

const CHAIN = /^block\d{1,2}$/;
const KEY = /^[A-Za-z0-9_]{3,64}$/;
const ERROR_CODE = /\((-\d+)\)/;

export type ModelCounts = Map<string, number>;

export interface PresetRef {
  setlist: unknown;
  number: unknown;
}

export interface PathReading {
  preset: PresetRef | null;
  models: ModelCounts;
  chain: number;
  used: number | null;
}

export interface DspCostsFirmware {
  namCost: unknown;
  pedal: boolean;
  pedalCost: unknown;
  [key: string]: unknown;
}

export interface FloorFirmwareLike {
  source?: unknown;
  nam_cost?: unknown;
  pedal?: unknown;
  pedal_cost?: unknown;
}

/** Implements the `confirmGap` helper in the DSP costs math module. */
export function confirmGap(kept: number): number {
  return Math.max(2.0, 0.15 * kept);
}

/** Implements the `base` helper in the DSP costs math module. */
export function base(key: unknown): string {
  const text = String(key);
  const hash = text.indexOf("#");
  return hash === -1 ? text : text.slice(0, hash);
}

/** Checks whether the value is a NAM block. */
export function isNam(key: unknown): boolean {
  return NAM_ENGINES.includes(base(key));
}

/** Implements the `numeric` helper in the DSP costs math module. */
function numeric(value: unknown): number | undefined {
  return typeof value === "number" ? value : undefined;
}

/** Implements the `round1` helper in the DSP costs math module. */
export function round1(value: number): number {
  if (!Number.isFinite(value)) return value;
  const sign = value < 0 || Object.is(value, -0) ? -1 : 1;
  const [integer, fraction = ""] = Math.abs(value).toFixed(20).split(".");
  const tenths = Number(integer ?? "0") * 10 + Number(fraction[0] ?? "0");
  const second = Number(fraction[1] ?? "0");
  const more = /[1-9]/.test(fraction.slice(2));
  const rounded = second > 5 || (second === 5 && more) || (second === 5 && !more && tenths % 2 !== 0);
  return sign * ((rounded ? tenths + 1 : tenths) / 10);
}

/** Implements the `declaredOf` helper in the DSP costs math module. */
export function declaredOf(firmware: { declared?: unknown } | null | undefined): UnknownRecord {
  if (!firmware || !("declared" in firmware)) return {};
  return isRecord(firmware.declared) ? { ...firmware.declared } : {};
}

/** Implements the `firmwareOf` helper in the DSP costs math module. */
export function firmwareOf(firmware: FloorFirmwareLike | null | undefined): DspCostsFirmware | null {
  if (!firmware || firmware.source !== "floor") return null;
  const pedal = Boolean(firmware.pedal);
  return { namCost: firmware.nam_cost, pedal, pedalCost: pedal ? firmware.pedal_cost : null };
}

/** Implements the `deviceLost` helper in the DSP costs math module. */
export function deviceLost(message: unknown): boolean {
  if (!isRecord(message)) return false;
  if (message.type === "toneTrace") {
    const found = ERROR_CODE.exec(String(message.error || ""));
    return found !== null && DEVICE_ERRORS.includes(found[1] ?? "");
  }
  if (message.type === "automaticSlotStatus") return message.state === "disconnected";
  if (message.type === "dspMeter") return message.event === "read-failed";
  return false;
}

/** Implements the `bounded` helper in the DSP costs math module. */
export function bounded(model: string, cost: number, total: number, shared: boolean): [string, number] | null {
  if (!(cost > 0 && cost <= 75) || cost > total || (shared && cost >= total)) return null;
  return [model, cost];
}

/** Implements the `subtract` helper in the DSP costs math module. */
function subtract(left: ModelCounts, right: ModelCounts): ModelCounts {
  const out: ModelCounts = new Map();
  for (const [key, count] of left) {
    const remaining = count - (right.get(key) ?? 0);
    if (remaining > 0) out.set(key, remaining);
  }
  return out;
}

/** Implements the `increment` helper in the DSP costs math module. */
function increment(counts: ModelCounts, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

/** Implements the `decrement` helper in the DSP costs math module. */
function decrement(counts: ModelCounts, key: string): void {
  const remaining = (counts.get(key) ?? 0) - 1;
  if (remaining > 0) counts.set(key, remaining);
  else counts.delete(key);
}

/** Implements the `difference` helper in the DSP costs math module. */
export function difference(before: ModelCounts, after: ModelCounts): [ModelCounts, ModelCounts] {
  const added = subtract(after, before);
  const removed = subtract(before, after);
  const gone = [...removed.entries()].flatMap(([key, count]) => Array.from({ length: count }, () => key));
  for (const key of gone) {
    const twin = [...added.keys()].find(
      (other) => base(other) === base(key) && other.includes("#") !== key.includes("#"),
    );
    if (twin === undefined) continue;
    decrement(added, twin);
    decrement(removed, key);
  }
  return [added, removed];
}

/** Implements the `modelsEqual` helper in the DSP costs math module. */
export function modelsEqual(left: ModelCounts, right: ModelCounts): boolean {
  if (left.size !== right.size) return false;
  for (const [key, count] of left) {
    if (right.get(key) !== count) return false;
  }
  return true;
}

/** Returns the total count. */
export function totalCount(counts: ModelCounts): number {
  let total = 0;
  for (const count of counts.values()) total += count;
  return total;
}

/** Returns the first key. */
export function firstKey(counts: ModelCounts): string {
  for (const key of counts.keys()) return key;
  return "";
}

/** Checks whether two values refer to the same preset. */
export function samePreset(left: PresetRef | null, right: PresetRef | null): boolean {
  if (left === null || right === null) return left === right;
  return left.setlist === right.setlist && left.number === right.number;
}

/** Implements the `presetOf` helper in the DSP costs math module. */
function presetOf(state: unknown): PresetRef | null {
  if (!isRecord(state) || !isRecord(state.preset)) return null;
  return { setlist: state.preset.setlist ?? null, number: state.preset.number ?? null };
}

/** Implements the `modelsOf` helper in the DSP costs math module. */
function modelsOf(state: unknown, dsp: number): ModelCounts {
  const counts: ModelCounts = new Map();
  if (!isRecord(state) || !Array.isArray(state.blocks)) return counts;
  for (const block of state.blocks) {
    if (!isRecord(block) || block.dsp !== dsp || !block.model) continue;
    increment(counts, String(block.model));
  }
  return counts;
}

/** Implements the `chainOf` helper in the DSP costs math module. */
function chainOf(state: unknown, dsp: number): number {
  if (!isRecord(state) || !Array.isArray(state.blocks)) return 0;
  return state.blocks.filter((block) => isRecord(block) && block.dsp === dsp && CHAIN.test(String(block.id))).length;
}

/** Implements the `usedOf` helper in the DSP costs math module. */
function usedOf(dsp: unknown, index: number): number | null {
  if (!Array.isArray(dsp) || dsp.length <= index) return null;
  const view = dsp[index];
  return isRecord(view) ? (numeric(view.used) ?? null) : null;
}

/** Implements the `readingOf` helper in the DSP costs math module. */
export function readingOf(state: unknown, dsp: unknown, index: number): PathReading {
  return {
    preset: presetOf(state),
    models: modelsOf(state, index),
    chain: chainOf(state, index),
    used: usedOf(dsp, index),
  };
}

/** Checks whether two values refer to the same reading. */
export function sameReading(left: PathReading, right: PathReading): boolean {
  return (
    samePreset(left.preset, right.preset) &&
    left.chain === right.chain &&
    left.used === right.used &&
    modelsEqual(left.models, right.models)
  );
}

/** Implements the `validStoredCost` helper in the DSP costs math module. */
function validStoredCost(key: string, value: unknown): value is number {
  return KEY.test(key) && !isNam(key) && typeof value === "number" && value > 0 && value <= 75;
}

/** Implements the `storedCosts` helper in the DSP costs math module. */
export function storedCosts(found: UnknownRecord): Record<string, number> {
  const costs: Record<string, number> = {};
  for (const [key, value] of Object.entries(found)) {
    if (validStoredCost(key, value)) costs[key] = round1(value);
  }
  return costs;
}

/** Checks whether two values refer to the same firmware. */
export function sameFirmware(left: UnknownRecord, right: UnknownRecord): boolean {
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key, index) => key === rightKeys[index] && Object.is(left[key], right[key]));
}
