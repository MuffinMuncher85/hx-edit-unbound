// Reading the unit's edit-buffer blob as the page's blocks, snapshots and topology (floor_live._device_state).

import {
  BLOCKS_PER_LANE,
  K_BODY,
  K_VALUES,
  SECTION_DSP,
  blockEnabled,
  blockModel,
  entryIndex,
  grid,
  isBlock,
} from "../helix/helixBlob";
import { snapshotEnabled, snapshotRecords, snapshotValues } from "../helix/helixSnapshots";
import { asMap } from "../helix/wireMsgpack";
import type { WireMap } from "../helix/wireTypes";
import { clone } from "../session/bytes";
import type { ParamValue, SessionBlock, SnapshotBlockRecord, SnapshotValueRecord } from "../session/types";
import {
  ENTRY_VALUES,
  INPUT_PARAMS,
  INPUT_ROUTE,
  INPUT_SYMBOLS,
  JOIN_NODE,
  JOIN_OUTPUT,
  JOIN_SYMBOL,
  OUTPUT_PARAMS,
  OUTPUT_ROUTE,
  OUTPUT_SYMBOL,
  ROUTE_BRANCH,
  SPLIT_INPUT,
  SPLIT_NODE,
  SPLIT_SYMBOLS,
  blockValuesFor,
  catalogSymbol,
  flowValues,
  parametersOf,
  symbolOf,
  valueOf,
} from "./liveModels";
import type { LiveModelContext } from "./liveTypes";

/** Implements the `bodyOf` helper in the live blob read module. */
function bodyOf(entry: unknown): WireMap {
  if (!(entry instanceof Map)) return new Map();
  return asMap(entry.get(K_BODY)) ?? new Map();
}

/** Implements the `entryAt` helper in the live blob read module. */
function entryAt(entries: readonly unknown[], index: number): unknown {
  return entries[index];
}

/** Implements the `routeWord` helper in the live blob read module. */
function routeWord(body: WireMap, key: number): number {
  const value = body.get(key);
  return typeof value === "number" && Number.isInteger(value) ? value : 0;
}

/** Implements the `routeInput` helper in the live blob read module. */
export function routeInput(body: WireMap): number {
  return routeWord(body, INPUT_ROUTE);
}

/** Implements the `routeOutput` helper in the live blob read module. */
export function routeOutput(body: WireMap): number {
  return routeWord(body, OUTPUT_ROUTE);
}

/** Implements the `placeOf` helper in the live blob read module. */
export function placeOf(entry: WireMap): number {
  const value = entry.get(13);
  return typeof value === "number" && Number.isInteger(value) ? value : 0;
}

/** Implements the `blockAt` helper in the live blob read module. */
function blockAt(body: WireMap, names: readonly string[]): Record<string, ParamValue> {
  const bundle = asMap(body.get(ENTRY_VALUES));
  const listed = bundle?.get(K_VALUES);
  if (!Array.isArray(listed)) return {};
  const out: Record<string, ParamValue> = {};
  names.forEach((name, index) => {
    if (index < listed.length) out[name] = valueOf(listed[index]);
  });
  return out;
}

/** Implements the `gridIndexOf` helper in the live blob read module. */
export function gridIndexOf(block: SessionBlock): number | null {
  const ident = String(block.id ?? "");
  if (ident === "inputA") return 0;
  if (ident === "outputA") return 9;
  if (ident === "split") return 10;
  if (ident === "join") return 19;
  if (!ident.startsWith("block") || !/^\d+$/.test(ident.slice(5))) return null;
  const position = Number(ident.slice(5));
  const lane = Math.floor(position / BLOCKS_PER_LANE);
  const place = position % BLOCKS_PER_LANE;
  if ((lane !== 0 && lane !== 1) || place < 0 || place >= BLOCKS_PER_LANE) return null;
  return entryIndex(lane, place);
}

/** Implements the `entryOf` helper in the live blob read module. */
export function entryOf(sections: WireMap, block: SessionBlock): unknown {
  if (block.dsp !== 0 && block.dsp !== 1) return null;
  const ident = String(block.id ?? "");
  const entries = grid(sections, block.dsp);
  if (ident === "inputA") return entries[0];
  if (ident === "outputA") return entries[9];
  if (ident === "split") return entries[10];
  if (ident === "join") return entries[19];
  if (!ident.startsWith("block") || !/^\d+$/.test(ident.slice(5))) return null;
  const position = Number(ident.slice(5));
  const lane = Math.floor(position / BLOCKS_PER_LANE);
  const place = position % BLOCKS_PER_LANE;
  if (lane > 1 || place >= BLOCKS_PER_LANE) return null;
  return entries[entryIndex(lane, place)];
}

/** Implements the `laneBlocks` helper in the live blob read module. */
function laneBlocks(ctx: LiveModelContext, dsp: number, entries: readonly unknown[]): SessionBlock[] {
  return [0, 1].flatMap((lane) => laneBlocksForLane(ctx, dsp, lane, entries));
}

/** Implements the `laneBlocksForLane` helper in the live blob read module. */
function laneBlocksForLane(
  ctx: LiveModelContext,
  dsp: number,
  lane: number,
  entries: readonly unknown[],
): SessionBlock[] {
  const blocks: SessionBlock[] = [];
  for (let position = 0; position < BLOCKS_PER_LANE; position++) {
    const block = laneBlock(ctx, dsp, lane, position, entryAt(entries, entryIndex(lane, position)));
    if (block) blocks.push(block);
  }
  return blocks;
}

/** Implements the `laneBlock` helper in the live blob read module. */
function laneBlock(
  ctx: LiveModelContext,
  dsp: number,
  lane: number,
  position: number,
  entry: unknown,
): SessionBlock | null {
  if (!isBlock(entry)) return null;
  const modelId = blockModel(entry);
  const found = catalogSymbol(ctx, modelId);
  const block: SessionBlock = {
    dsp,
    id: `block${lane * BLOCKS_PER_LANE + position}`,
    model: found.symbol,
    position,
    path: lane,
    enabled: blockEnabled(entry),
    values: blockValuesFor(ctx, modelId, entry),
  };
  if (found.stereo !== null) block.stereo = found.stereo;
  return block;
}

/** Implements the `endpoint` helper in the live blob read module. */
function endpoint(block: Partial<SessionBlock>): SessionBlock {
  return { ...block, enabled: true } as SessionBlock;
}

/** Implements the `deviceBlocks` helper in the live blob read module. */
export function deviceBlocks(ctx: LiveModelContext, sections: WireMap): SessionBlock[] {
  const blocks: SessionBlock[] = [];
  for (const dsp of SECTION_DSP) {
    const entries = grid(sections, dsp);
    const inputBody = bodyOf(entries[0]);
    const outputBody = bodyOf(entries[9]);
    const splitBody = bodyOf(entries[10]);
    const joinBody = bodyOf(entries[19]);
    const laneBInput = asMap(splitBody.get(SPLIT_INPUT)) ?? new Map();
    const laneBOutput = asMap(joinBody.get(JOIN_OUTPUT)) ?? new Map();
    const split = asMap(splitBody.get(SPLIT_NODE)) ?? new Map();
    const join = asMap(joinBody.get(JOIN_NODE)) ?? new Map();
    blocks.push(
      endpoint({
        dsp,
        id: "inputA",
        model: INPUT_SYMBOLS[dsp] ?? "",
        position: 0,
        path: 0,
        input: routeInput(inputBody),
        values: blockAt(inputBody, INPUT_PARAMS),
      }),
      endpoint({
        dsp,
        id: "inputB",
        model: INPUT_SYMBOLS[dsp] ?? "",
        position: 0,
        path: 1,
        input: routeInput(laneBInput),
        values: blockAt(laneBInput, INPUT_PARAMS),
      }),
      ...laneBlocks(ctx, dsp, entries),
      endpoint({
        dsp,
        id: "outputA",
        model: OUTPUT_SYMBOL,
        position: 9,
        path: 0,
        output: routeOutput(outputBody),
        values: blockAt(outputBody, OUTPUT_PARAMS),
      }),
      endpoint({
        dsp,
        id: "outputB",
        model: OUTPUT_SYMBOL,
        position: 9,
        path: 1,
        output: routeOutput(laneBOutput),
        values: blockAt(laneBOutput, OUTPUT_PARAMS),
      }),
      {
        dsp,
        id: "split",
        model: symbolOf(ctx, split.get(8)) || SPLIT_SYMBOLS[0],
        position: placeOf(split),
        path: 0,
        enabled: splitEnabled(split),
        values: flowValues(ctx, split),
      },
      {
        dsp,
        id: "join",
        model: symbolOf(ctx, join.get(8)) || JOIN_SYMBOL,
        position: placeOf(join),
        path: 0,
        enabled: splitEnabled(join),
        values: flowValues(ctx, join),
      },
    );
  }
  return blocks;
}

/** Splits the enabled. */
function splitEnabled(node: WireMap): boolean {
  return node.has(10) ? Boolean(node.get(10)) : true;
}

/** Implements the `topologyWord` helper in the live blob read module. */
export function topologyWord(sections: WireMap, dsp: number): string {
  const entries = grid(sections, dsp);
  const split = Boolean(bodyOf(entries[10]).get(ROUTE_BRANCH));
  const join = Boolean(bodyOf(entries[19]).get(ROUTE_BRANCH));
  const laneB = entries.slice(11, 19).some((entry) => isBlock(entry));
  if (!(split || join || laneB)) return "A";
  return `${split ? "S" : ""}AB${join ? "J" : ""}`;
}

interface SnapshotPlace {
  position: number | null;
  entry: unknown;
}

/** Implements the `snapshotPlaces` helper in the live blob read module. */
function snapshotPlaces(sections: WireMap, blocks: readonly SessionBlock[]): Map<string, SnapshotPlace> {
  const places = new Map<string, SnapshotPlace>();
  for (const block of blocks) {
    places.set(`${block.dsp}:${block.id}`, {
      position: gridIndexOf(block),
      entry: entryOf(sections, block),
    });
  }
  return places;
}

/** Implements the `deviceSnapshots` helper in the live blob read module. */
export function deviceSnapshots(
  ctx: LiveModelContext,
  sections: WireMap,
  snapshots: readonly string[],
  blocks: readonly SessionBlock[],
): SnapshotValueRecord[] {
  const count = Math.max(snapshots.length, 1);
  const records = snapshotRecords(sections);
  const places = snapshotPlaces(sections, blocks);
  const out: SnapshotValueRecord[] = [];
  for (let index = 0; index < count; index++) {
    out.push(snapshotAt(ctx, sections, records, places, blocks, index));
  }
  return out;
}

/** Implements the `snapshotAt` helper in the live blob read module. */
function snapshotAt(
  ctx: LiveModelContext,
  sections: WireMap,
  records: ReturnType<typeof snapshotRecords>,
  places: Map<string, SnapshotPlace>,
  blocks: readonly SessionBlock[],
  index: number,
): SnapshotValueRecord {
  const values = snapshotValues(sections, index);
  const snapshot: SnapshotValueRecord = {};
  for (const block of blocks) {
    const identity = `${block.dsp}:${block.id}`;
    const record: SnapshotBlockRecord = {
      enabled: block.enabled ?? true,
      values: clone(block.values ?? {}),
    };
    applySnapshotRecord(ctx, sections, records, places.get(identity), block, values, index, record);
    snapshot[identity] = record;
  }
  return snapshot;
}

/** Applies the snapshot record. */
function applySnapshotRecord(
  ctx: LiveModelContext,
  sections: WireMap,
  records: ReturnType<typeof snapshotRecords>,
  place: SnapshotPlace | undefined,
  block: SessionBlock,
  values: Map<number, unknown>,
  index: number,
  record: SnapshotBlockRecord,
): void {
  if (!place || place.position === null || !isBlock(place.entry)) return;
  const enabled = snapshotEnabled(sections, index, block.dsp, place.position);
  if (enabled !== null) record.enabled = enabled;
  const names = parametersOf(ctx, blockModel(place.entry));
  for (const item of records) {
    if (item.dsp !== block.dsp || item.grid !== place.position || !values.has(item.row)) continue;
    const name = names[item.param];
    if (name !== undefined && name in record.values) record.values[name] = valueOf(values.get(item.row));
  }
}
