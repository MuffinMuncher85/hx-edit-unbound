// Shared constants, shapes and validators for the controller/footswitch assignment codec.

import { isRecord, type WireMap } from "./wireMsgpack";

export const ASSIGNMENTS_SECTION = 4;
export const SWITCH_SECTION = 3;
export const SWITCHES = 8;
export const SWITCHED_WHAT = 11;
export const SWITCHED_ON = 8;

export const K_PLACE = 0;
export const K_SOURCE = 0;
export const K_KIND = 1;
export const K_MIN = 2;
export const K_MAX = 3;
export const K_TARGET_TYPE = 4;
export const K_BLOCK = 5;
export const K_TARGET = 6;
export const K_CC = 7;
export const K_GLOBAL = 8;
export const K_BYPASS = 9;
export const K_FLAG = 13;

export const K_TARGET_PATH = 28;
export const K_TARGET_PARAM = 29;
export const K_TARGET_SETTING = 41;
export const BYPASS_TARGET = 5;
export const PARAMETER_KIND = 4;

export const DSP_COUNT = 2;
export const GRID_SIZE = 20;
export const MAX_BLOCK = DSP_COUNT * GRID_SIZE - 1;
export const MAX_SOURCE = 19;

export const EXPRESSION_1 = 1;
export const EXPRESSION_2 = 2;
export const EXPRESSION_3 = 3;
export const VARIAX_VOLUME = 4;
export const VARIAX_TONE = 5;
export const FOOTSWITCH_FIRST_SOURCE = 6;
export const FOOTSWITCH_LAST_SOURCE = 16;
export const FOOTSWITCH_COUNT = 11;
export const MIDI_CC_SOURCE = 18;
export const SNAPSHOTS_SOURCE = 19;
export const FOOTSWITCH_FIRST_INDEX = 1;
export const FOOTSWITCH_LAST_INDEX = 11;

export const SOURCE_ARRAY_LENGTH = 20;
export const SWITCH_ON_BLOCK_KIND = 1;

export type AssignmentKind = "param" | "bypass" | "global";

export interface ParsedAssignment {
  kind: AssignmentKind;
  source: number;
  block: number;
  dsp: number;
  grid: number;
  param: number | null;
  setting: boolean;
  min: number;
  max: number;
  cc: number | null;
  bypass: unknown;
  global: unknown;
  place: unknown;
  entry: WireMap;
}

export interface ParameterControl {
  controller: number;
  min: number;
  max: number;
  cc: number;
}

export interface SetControllerOptions {
  min?: unknown;
  max?: unknown;
  cc?: unknown;
}

export interface Match {
  sourceIndex: number;
  position: number;
  item: WireMap;
  inner: unknown;
}

export interface BypassMatch extends Match {
  inner: WireMap;
}

/** Implements the `whole` helper in the helix assign shared module. */
export function whole(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

/** Implements the `end` helper in the helix assign shared module. */
export function end(value: unknown): number | null {
  if (typeof value === "boolean") return value ? 1.0 : 0.0;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Implements the `ccNumber` helper in the helix assign shared module. */
export function ccNumber(value: unknown): number | null {
  return whole(value) && value >= 0 && value <= 127 ? value : null;
}

/** Implements the `gridBlock` helper in the helix assign shared module. */
export function gridBlock(dsp: unknown, gridIndex: unknown): number | null {
  if (!whole(dsp) || dsp < 0 || dsp >= DSP_COUNT) return null;
  if (!whole(gridIndex) || gridIndex < 0 || gridIndex >= GRID_SIZE) return null;
  return dsp * GRID_SIZE + gridIndex;
}

/** Implements the `flatBlock` helper in the helix assign shared module. */
export function flatBlock(value: unknown): number | null {
  return whole(value) && value >= 0 && value <= MAX_BLOCK ? value : null;
}

/** Implements the `sourceOrdinal` helper in the helix assign shared module. */
export function sourceOrdinal(value: unknown): number | null {
  return whole(value) && value >= 0 && value <= MAX_SOURCE ? value : null;
}

/** Returns the param count. */
export function paramCount(params: unknown): number | null {
  if (params === null || params === undefined) return null;
  if (whole(params)) return params >= 0 ? params : -1;
  if (Array.isArray(params)) return params.length;
  return -1;
}

/** Implements the `paramEnds` helper in the helix assign shared module. */
export function paramEnds(params: unknown, index: number): [number | null, number | null] {
  if (!Array.isArray(params) || index < 0 || index >= params.length) return [null, null];
  const meta = params[index];
  if (!isRecord(meta)) return [null, null];
  return [end(meta["min"]), end(meta["max"])];
}

/** Implements the `midiCc` helper in the helix assign shared module. */
export function midiCc(inner: WireMap): number | null {
  for (const key of [K_KIND, K_CC]) {
    const value = ccNumber(inner.get(key));
    if (value !== null) return value;
  }
  return null;
}

/** Implements the `paramTarget` helper in the helix assign shared module. */
export function paramTarget(inner: unknown, block: number, paramIndex: number): boolean {
  if (!(inner instanceof Map) || inner.has(K_BYPASS)) return false;
  const target = inner.get(K_TARGET);
  if (!(target instanceof Map) || target.get(K_TARGET_SETTING) === true) return false;
  return (
    whole(inner.get(K_BLOCK)) &&
    inner.get(K_BLOCK) === block &&
    whole(target.get(K_TARGET_PARAM)) &&
    target.get(K_TARGET_PARAM) === paramIndex
  );
}

/** Implements the `paramMatches` helper in the helix assign shared module. */
export function paramMatches(bySource: unknown[]): Match[] {
  const matches: Match[] = [];
  bySource.forEach((entries, sourceIndex) => {
    if (sourceIndex === 0 || !Array.isArray(entries)) return;
    entries.forEach((item, position) => {
      if (!(item instanceof Map)) return;
      const inner = item.get(1);
      if (inner instanceof Map && inner.has(K_BYPASS)) return;
      matches.push({ sourceIndex, position, item, inner });
    });
  });
  return matches;
}

/** Implements the `bypassMatches` helper in the helix assign shared module. */
export function bypassMatches(bySource: unknown[]): BypassMatch[] {
  const matches: BypassMatch[] = [];
  bySource.forEach((entries, sourceIndex) => {
    if (sourceIndex === 0 || !Array.isArray(entries)) return;
    entries.forEach((item, position) => {
      if (!(item instanceof Map)) return;
      const inner = item.get(1);
      if (inner instanceof Map && inner.has(K_BYPASS)) {
        matches.push({ sourceIndex, position, item, inner });
      }
    });
  });
  return matches;
}

/** Removes the matches. */
export function removeMatches(bySource: unknown[], positions: [number, number][]): void {
  const byList = new Map<number, number[]>();
  for (const [sourceIndex, position] of positions) {
    const list = byList.get(sourceIndex) ?? [];
    list.push(position);
    byList.set(sourceIndex, list);
  }
  for (const [sourceIndex, places] of byList) {
    const entries = bySource[sourceIndex];
    if (!Array.isArray(entries)) continue;
    removeAt(entries, places);
    if (entries.length === 0) bySource[sourceIndex] = null;
  }
}

/** Removes the at. */
function removeAt(entries: unknown[], places: number[]): void {
  places.sort((left, right) => right - left);
  for (const position of places) {
    if (position >= 0 && position < entries.length) entries.splice(position, 1);
  }
}

/** Ensures the source. */
export function ensureSource(bySource: unknown[], source: number): unknown[] | null {
  while (bySource.length < SOURCE_ARRAY_LENGTH) bySource.push(null);
  while (bySource.length <= source) bySource.push(null);
  let entries = bySource[source];
  if (entries === null || entries === undefined) {
    entries = [];
    bySource[source] = entries;
  }
  return Array.isArray(entries) ? entries : null;
}

/** Implements the `nextPlace` helper in the helix assign shared module. */
export function nextPlace(entries: unknown[]): number {
  let highest = -1;
  for (const item of entries) {
    if (!(item instanceof Map)) continue;
    const place = item.get(K_PLACE);
    if (whole(place) && place >= 0 && place > highest) highest = place;
  }
  return highest + 1;
}

/** Implements the `sourceForFootswitch` helper in the helix assign shared module. */
export function sourceForFootswitch(n: unknown): number | null {
  if (!whole(n) || n < FOOTSWITCH_FIRST_INDEX || n > FOOTSWITCH_LAST_INDEX) return null;
  return n + FOOTSWITCH_FIRST_SOURCE - 1;
}

/** Implements the `footswitchForSource` helper in the helix assign shared module. */
export function footswitchForSource(source: unknown): number | null {
  if (!whole(source) || source < FOOTSWITCH_FIRST_SOURCE || source > FOOTSWITCH_LAST_SOURCE) {
    return null;
  }
  return source - FOOTSWITCH_FIRST_SOURCE + 1;
}

/** Implements the `provided` helper in the helix assign shared module. */
export function provided(value: unknown): boolean {
  return value !== null && value !== undefined;
}
