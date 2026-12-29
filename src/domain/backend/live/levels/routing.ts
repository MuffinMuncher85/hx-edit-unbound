// Raw blob operations for Level scan routing, output Level reads/writes and snapshot-controlled
// output assignments. The caller owns commit/restore; blobs never leave the live worker.

import { ASSIGNMENTS_SECTION, SNAPSHOTS_SOURCE, controlsFor, parse, setController } from "../../helix/helixAssign";
import type { ParsedAssignment } from "../../helix/helixAssignShared";
import { K_BODY, K_VALUES, SNAPSHOT_VALUES, grid } from "../../helix/helixBlob";
import { snapshotEntry, setSnapshotValue, snapshotValues } from "../../helix/helixSnapshots";
import { asMap, markFloatKeys, type WireMap } from "../../helix/wireMsgpack";
import { ENTRY_VALUES } from "../liveModels";
import type { LivePresetState } from "../liveTypes";
import type { SessionBlock, SessionModelParam } from "../../session/types";
import { scanPreflight } from "./analysis";
import { LevelError } from "./types";

export const USB_78 = 16;
export const USB_12 = 10;
export const OUTPUT_GAIN_MIN = -120;
export const OUTPUT_GAIN_MAX = 20;

const OUTPUT_GRID = 9;
const OUTPUT_GAIN_PARAM = 1;
const INPUT_ROUTE_KEY = 5;
const OUTPUT_ROUTE_KEY = 6;
const SPLIT_INPUT_KEY = 14;

/** Implements the `bodyOf` helper in the routing module. */
function bodyOf(entry: unknown): WireMap {
  if (!(entry instanceof Map)) throw new LevelError("The preset's route block is missing.");
  const body = asMap(entry.get(K_BODY));
  if (!body) throw new LevelError("The preset's route block has no body.");
  return body;
}

/** Implements the `outputBlock` helper in the routing module. */
function outputBlock(state: Pick<LivePresetState, "blocks">, dsp: number): SessionBlock | undefined {
  return state.blocks.find((block) => block.dsp === dsp && block.id === "outputA");
}

/** Route every active input to USB 7/8 and every final output A to USB 1/2 for a scan. */
export function installMeasuringRoutes(sections: WireMap, state: LivePresetState): number[] {
  const { outputs, inputs } = scanPreflight(state);
  for (const input of inputs) routeInput(sections, input);
  for (const dsp of outputs) routeOutput(sections, dsp);
  return outputs;
}

/** Implements the `routeInput` helper in the routing module. */
function routeInput(sections: WireMap, input: { dsp: number; id: "inputA" | "inputB" }): void {
  const entries = grid(sections, input.dsp);
  if (input.id === "inputA") {
    bodyOf(entries[0]).set(INPUT_ROUTE_KEY, USB_78);
    return;
  }
  const lane = asMap(bodyOf(entries[10]).get(SPLIT_INPUT_KEY));
  if (lane) lane.set(INPUT_ROUTE_KEY, USB_78);
}

/** Implements the `routeOutput` helper in the routing module. */
function routeOutput(sections: WireMap, dsp: number): void {
  bodyOf(grid(sections, dsp)[OUTPUT_GRID]).set(OUTPUT_ROUTE_KEY, USB_12);
}

/** The current output A Level for a path, or null when the state has no numeric value. */
export function outputGain(state: Pick<LivePresetState, "blocks">, dsp: number): number | null {
  const value = outputBlock(state, dsp)?.values?.gain;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Write the current output A Level into the raw output body (not the stored snapshot values). */
export function setCurrentOutputGain(sections: WireMap, dsp: number, value: number): void {
  const body = bodyOf(grid(sections, dsp)[OUTPUT_GRID]);
  const listed = asMap(body.get(ENTRY_VALUES))?.get(K_VALUES);
  if (!Array.isArray(listed) || listed.length < 2) throw new LevelError("The output block has no Level value.");
  listed[OUTPUT_GAIN_PARAM] = value;
}

/** Implements the `snapshotRows` helper in the routing module. */
function snapshotRows(sections: WireMap, index: number): unknown[] {
  const entry = snapshotEntry(sections, index);
  if (!entry) throw new LevelError(`The preset has no snapshot ${index + 1}.`);
  const rows = entry.get(SNAPSHOT_VALUES);
  if (Array.isArray(rows)) return rows;
  const created: unknown[] = [];
  entry.set(SNAPSHOT_VALUES, created);
  return created;
}

/** Adds the snapshot row. */
function addSnapshotRow(rows: unknown[], place: number, value: number): void {
  if (rows.some((row) => Array.isArray(row) && row.length >= 3 && row[1] === place)) return;
  const row: unknown[] = [false, place, value];
  markFloatKeys(row, [2]);
  rows.push(row);
}

/** Implements the `usedSnapshotPlaces` helper in the routing module. */
function usedSnapshotPlaces(sections: WireMap, snapshotCount: number): Set<number> {
  const used = new Set<number>();
  const rows = Array.from({ length: snapshotCount }, (_, index) => snapshotRows(sections, index)).flat();
  for (const row of rows) {
    if (Array.isArray(row) && typeof row[1] === "number" && Number.isInteger(row[1])) used.add(row[1]);
  }
  return used;
}

/** Implements the `ownAssignment` helper in the routing module. */
function ownAssignment(sections: WireMap, entry: WireMap): WireMap | null {
  for (const item of assignmentItems(sections)) {
    if (item instanceof Map && item.get(1) === entry) return item;
  }
  return null;
}

/** Implements the `usedAssignmentPlaces` helper in the routing module. */
function usedAssignmentPlaces(sections: WireMap, own: WireMap): Set<number> {
  const used = new Set<number>();
  for (const item of assignmentItems(sections)) {
    if (item instanceof Map && typeof item.get(0) === "number" && item.get(1) !== own) used.add(item.get(0));
  }
  return used;
}

/** Implements the `assignmentItems` helper in the routing module. */
function assignmentItems(sections: WireMap): unknown[] {
  const table = sections.get(ASSIGNMENTS_SECTION);
  if (!Array.isArray(table)) return [];
  return table.flatMap((entries) => (Array.isArray(entries) ? entries : []));
}

/** Make output A's Level snapshot-controlled, returning the snapshot value row and whether it was added. */
export function snapshotGainPlace(
  sections: WireMap,
  dsp: number,
  snapshotCount: number,
  value: number,
  params: readonly SessionModelParam[],
): { place: number; added: boolean } {
  const source = controlsFor(sections, dsp, OUTPUT_GRID, params).get(OUTPUT_GAIN_PARAM)?.controller ?? 0;
  if (source !== 0 && source !== SNAPSHOTS_SOURCE) {
    throw new LevelError(`Path ${dsp + 1}’s output Level is on a pedal or another controller (not Snapshots).`);
  }
  const added = source === 0;
  if (added) addSnapshotController(sections, dsp, params);
  const match = parse(sections).find(
    (item) =>
      item.kind === "param" &&
      item.block === dsp * 20 + OUTPUT_GRID &&
      item.param === OUTPUT_GAIN_PARAM &&
      item.source === SNAPSHOTS_SOURCE,
  );
  if (!match) throw new LevelError(`The snapshots record for path ${dsp + 1}’s output Level was not written.`);
  const rawPlace = match.place;
  if (typeof rawPlace !== "number" || !Number.isInteger(rawPlace) || rawPlace < 0) {
    throw new LevelError("The output Level has no snapshot row yet.");
  }
  const place = resolvePlace(sections, match, added, snapshotCount, rawPlace);
  addPlaceRows(sections, snapshotCount, place, value);
  return { place, added };
}

/** Adds the snapshot controller. */
function addSnapshotController(sections: WireMap, dsp: number, params: readonly SessionModelParam[]): void {
  const ok = setController(sections, dsp, OUTPUT_GRID, OUTPUT_GAIN_PARAM, params, SNAPSHOTS_SOURCE, {
    min: OUTPUT_GAIN_MIN,
    max: OUTPUT_GAIN_MAX,
  });
  if (!ok) throw new LevelError(`Could not put path ${dsp + 1}’s output Level on snapshots.`);
}

/** Resolves the place. */
function resolvePlace(
  sections: WireMap,
  match: ParsedAssignment,
  added: boolean,
  snapshotCount: number,
  rawPlace: number,
): number {
  if (!added) return rawPlace;
  const used = new Set([
    ...usedAssignmentPlaces(sections, match.entry),
    ...usedSnapshotPlaces(sections, snapshotCount),
  ]);
  if (!used.has(rawPlace)) return rawPlace;
  const place = Math.max(...used) + 1;
  const item = ownAssignment(sections, match.entry);
  if (item) item.set(0, place);
  return place;
}

/** Adds the place rows. */
function addPlaceRows(sections: WireMap, snapshotCount: number, place: number, value: number): void {
  for (let index = 0; index < snapshotCount; index++) {
    addSnapshotRow(snapshotRows(sections, index), place, value);
  }
}

/** Implements the `gainRows` helper in the routing module. */
export function gainRows(sections: WireMap, place: number, snapshotCount: number, current: number): number[] {
  const rows: number[] = [];
  for (let index = 0; index < snapshotCount; index++) {
    const value = snapshotValues(sections, index).get(place);
    rows.push(typeof value === "number" && Number.isFinite(value) ? value : current);
  }
  return rows;
}

/** Sets the snapshot gain. */
export function setSnapshotGain(sections: WireMap, snapshotIndex: number, place: number, value: number): void {
  if (!setSnapshotValue(sections, snapshotIndex, place, value)) {
    throw new LevelError(`The preset has no snapshot value row ${place}.`);
  }
  for (const row of snapshotRows(sections, snapshotIndex)) {
    if (Array.isArray(row) && row[1] === place) markFloatKeys(row, [2]);
  }
}

/** Restores the output controller. */
export function restoreOutputController(sections: WireMap, dsp: number, params: readonly SessionModelParam[]): void {
  if (!setController(sections, dsp, OUTPUT_GRID, OUTPUT_GAIN_PARAM, params, 0)) {
    throw new LevelError(`Could not restore path ${dsp + 1}’s output Level controller.`);
  }
}

/** Implements the `clampTrim` helper in the routing module. */
export function clampTrim(level: number, change: number): number {
  return Math.max(OUTPUT_GAIN_MIN, Math.min(OUTPUT_GAIN_MAX, Math.round((level + change) * 10) / 10)) + 0;
}
