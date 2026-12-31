// Validation helpers for importing a Workbench demo preset document.

import { isRecord } from "../catalog/catalogRecord";
import type { UnknownRecord } from "../library/types";
import { isFiniteNumber, isWholeNumber } from "./bytes";
import { IR_BLOCK } from "./blockActions";
import type {
  ControlAssignment,
  DemoAssignment,
  DemoContext,
  FootswitchAssignment,
  ParamValue,
  SessionBlock,
  SnapshotValueRecord,
} from "./types";

export interface BlockValidation {
  blocks: SessionBlock[];
  error?: string;
}

/** Implements the `identityOf` helper in the demo JSON validate module. */
function identityOf(block: { dsp: unknown; id: unknown }): string {
  return `${String(block.dsp)}:${String(block.id)}`;
}

/** Implements the `validBlockShape` helper in the demo JSON validate module. */
function validBlockShape(raw: UnknownRecord, ctx: DemoContext, offered: Set<string>): string | null {
  const dsp = raw.dsp;
  const ident = raw.id;
  const model = raw.model;
  const lane = raw.path === undefined ? 0 : raw.path;
  const place = raw.position;
  const enabled = raw.enabled === undefined ? true : raw.enabled;
  const slot = raw.slot;
  if (![0, 1].includes(dsp as number) || typeof ident !== "string" || !/^block\d{1,2}$/.test(ident)) {
    return "Invalid preset JSON: block model or position refused.";
  }
  const sampleCapture =
    typeof model === "string" &&
    (ctx.catalog.nam ?? []).includes(model) &&
    ctx.state.captures.some((item) => item.slot === slot);
  const sampleIr = model === IR_BLOCK && ctx.state.irs.some((item) => item.slot === slot);
  const modelOk = typeof model === "string" && (offered.has(model) || sampleCapture || sampleIr);
  const laneOk = lane === 0 || lane === 1;
  const placeOk = isWholeNumber(place) && place >= 0 && place <= 7;
  const shapeOk = modelOk && laneOk && placeOk && typeof enabled === "boolean";
  if (!shapeOk) return "Invalid preset JSON: block model or position refused.";
  if ((sampleCapture || sampleIr) && !isWholeNumber(slot))
    return "Invalid preset JSON: block model or position refused.";
  return null;
}

/** Implements the `blockFromRaw` helper in the demo JSON validate module. */
function blockFromRaw(raw: UnknownRecord, ctx: DemoContext): SessionBlock {
  const block: SessionBlock = {
    dsp: raw.dsp as number,
    id: String(raw.id),
    model: String(raw.model),
    position: raw.position as number,
    path: (raw.path === undefined ? 0 : raw.path) as number,
    enabled: raw.enabled === undefined ? true : Boolean(raw.enabled),
  };
  const sampleCapture =
    (ctx.catalog.nam ?? []).includes(block.model) && ctx.state.captures.some((item) => item.slot === raw.slot);
  const sampleIr = block.model === IR_BLOCK && ctx.state.irs.some((item) => item.slot === raw.slot);
  if (sampleCapture || sampleIr) block.slot = raw.slot as number;
  const version = ctx.stereoVersion(block.model, raw);
  if (version !== null) block.stereo = version;
  return block;
}

/** Validates the import blocks. */
export function validateImportBlocks(ctx: DemoContext, rawBlocks: unknown): BlockValidation {
  if (!Array.isArray(rawBlocks) || rawBlocks.length > 16) {
    return { blocks: [], error: "Invalid preset JSON: check the name, tempo, snapshots and blocks." };
  }
  const offered = ctx.offeredModels();
  const blocks: SessionBlock[] = [];
  const identities = new Set<string>();
  const places = new Set<string>();
  for (const raw of rawBlocks) {
    if (!isRecord(raw)) return { blocks: [], error: "Invalid preset JSON: malformed block." };
    const shape = validBlockShape(raw, ctx, offered);
    if (shape) return { blocks: [], error: shape };
    const lane = raw.path === undefined ? 0 : raw.path;
    const identity = identityOf({ dsp: raw.dsp, id: raw.id });
    const placeKey = `${String(raw.dsp)}:${String(lane)}:${String(raw.position)}`;
    if (identities.has(identity) || places.has(placeKey)) {
      return { blocks: [], error: "Invalid preset JSON: block model or position refused." };
    }
    identities.add(identity);
    places.add(placeKey);
    blocks.push(blockFromRaw(raw, ctx));
  }
  if ([0, 1].some((dsp) => blocks.filter((block) => block.dsp === dsp).length > 8)) {
    return { blocks: [], error: "Invalid preset JSON: at most eight blocks per DSP." };
  }
  for (const dsp of [0, 1]) {
    const total = blocks
      .filter((block) => block.dsp === dsp)
      .reduce((sum, block) => sum + ctx.stereoFigure(block.model, block.stereo), 0);
    if (total > 75) return { blocks: [], error: "Invalid preset JSON: the 75-unit DSP budget is exceeded." };
  }
  return { blocks };
}

/** Validates the snapshot values. */
function validateSnapshotValues(
  ctx: DemoContext,
  blocks: SessionBlock[],
  rawValues: unknown[],
  count: number,
): { values?: SnapshotValueRecord[]; error?: string } {
  const result: SnapshotValueRecord[] = Array.from({ length: count }, () => ({}));
  for (let index = 0; index < count; index += 1) {
    const source = rawValues[index];
    if (!isRecord(source)) return { error: "Invalid preset JSON: malformed snapshot values." };
    const converted = validateSnapshotRecords(ctx, blocks, source);
    if (typeof converted === "string") return { error: converted };
    result[index] = converted;
  }
  return { values: result };
}

/** Validates the snapshot records. */
function validateSnapshotRecords(
  ctx: DemoContext,
  blocks: SessionBlock[],
  source: UnknownRecord,
): SnapshotValueRecord | string {
  const records: SnapshotValueRecord = {};
  for (const [blockKey, rawRecord] of Object.entries(source)) {
    const block = blocks.find((item) => identityOf(item) === blockKey);
    if (!block || !isRecord(rawRecord) || typeof rawRecord.enabled !== "boolean" || !isRecord(rawRecord.values)) {
      return "Invalid preset JSON: a value belongs to an unknown block.";
    }
    const record = validateBlockValues(ctx, block, rawRecord.values);
    if (typeof record === "string") return record;
    records[blockKey] = { enabled: rawRecord.enabled, values: record };
  }
  return records;
}

/** Validates the block values. */
function validateBlockValues(
  ctx: DemoContext,
  block: SessionBlock,
  rawValues: UnknownRecord,
): Record<string, ParamValue> | string {
  const params = new Map(
    (ctx.catalog.models?.[block.model]?.params ?? [])
      .filter((param) => param.id !== undefined)
      .map((param) => [param.id, param]),
  );
  const values: Record<string, ParamValue> = {};
  for (const [key, value] of Object.entries(rawValues)) {
    const param = params.get(key);
    if (
      !param ||
      (typeof value === "boolean" && param.kind !== "switch") ||
      !(typeof value === "number" || typeof value === "boolean")
    ) {
      return "Invalid preset JSON: parameter value refused.";
    }
    if (
      isFiniteNumber(value) &&
      typeof param.min === "number" &&
      typeof param.max === "number" &&
      (value < param.min || value > param.max)
    ) {
      return "Invalid preset JSON: parameter out of range.";
    }
    values[key] = value;
  }
  return values;
}

/** Implements the `importedSnapshotValues` helper in the demo JSON validate module. */
export function importedSnapshotValues(
  ctx: DemoContext,
  blocks: SessionBlock[],
  snapshots: number,
  rawValues: unknown,
): { values?: SnapshotValueRecord[]; error?: string } | null {
  if (rawValues === undefined || rawValues === null) return null;
  if (!Array.isArray(rawValues) || rawValues.length !== snapshots) {
    return { error: "Invalid preset JSON: inconsistent snapshot count." };
  }
  return validateSnapshotValues(ctx, blocks, rawValues, snapshots);
}

const CONTROLLERS = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 18, 19]);

/** Validates the control. */
function validateControl(key: string, value: unknown, params: Set<unknown>): ControlAssignment | null {
  if (!params.has(key) || !isRecord(value)) return null;
  const controller = value.controller === undefined ? 19 : value.controller;
  if (typeof controller !== "number" || !CONTROLLERS.has(controller)) return null;
  const control: ControlAssignment = { controller };
  for (const field of ["min", "max"] as const) {
    if (!(field in value)) continue;
    const number = value[field];
    if (!isFiniteNumber(number) || number < 0 || number > 1) return null;
    control[field] = number;
  }
  if ("cc" in value) {
    const cc = value.cc;
    if (!isWholeNumber(cc) || cc < 0 || cc > 127) return null;
    control.cc = cc;
  }
  return control;
}

/** Validates the footswitch. */
function validateFootswitch(raw: unknown): FootswitchAssignment | null {
  if (!isRecord(raw)) return null;
  const { index, color, label, momentary, enabled, cc } = raw;
  if (index !== undefined && index !== null && (!isWholeNumber(index) || index < 1 || index > 12)) return null;
  if (!isWholeNumber(color) || color < 0) return null;
  if (typeof label !== "string" || label.length > 16 || /[^\x20-\x7e]/.test(label)) return null;
  if (typeof momentary !== "boolean" || typeof enabled !== "boolean") return null;
  if (!isWholeNumber(cc) || cc < 0 || cc > 127) return null;
  return { index: index ?? null, color, label, momentary, enabled, cc };
}

/** Validates the assignments. */
export function validateAssignments(
  ctx: DemoContext,
  blocks: SessionBlock[],
  raw: unknown,
): Record<string, DemoAssignment> | null {
  if (!isRecord(raw)) return null;
  const known = new Map(blocks.map((block) => [identityOf(block), block]));
  const result: Record<string, DemoAssignment> = {};
  for (const [identity, assignment] of Object.entries(raw)) {
    const block = known.get(identity);
    if (!block || !isRecord(assignment)) return null;
    const params = new Set((ctx.catalog.models?.[block.model]?.params ?? []).map((param) => param.id));
    const rawControls = assignment.controls === undefined ? {} : assignment.controls;
    if (!isRecord(rawControls)) return null;
    const controls = validateControls(rawControls, params);
    if (!controls) return null;
    const footswitch = validateFootswitch(assignment.footswitch === undefined ? {} : assignment.footswitch);
    if (!footswitch) return null;
    result[identity] = { dsp: block.dsp, id: block.id, controls, footswitch };
  }
  return result;
}

/** Validates the controls. */
function validateControls(rawControls: UnknownRecord, params: Set<unknown>): Record<string, ControlAssignment> | null {
  const controls: Record<string, ControlAssignment> = {};
  for (const [key, value] of Object.entries(rawControls)) {
    const control = validateControl(key, value, params);
    if (!control) return null;
    controls[key] = control;
  }
  return controls;
}
