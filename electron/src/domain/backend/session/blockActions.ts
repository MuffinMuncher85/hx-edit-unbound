// Block-level demo actions: set/model/capture/ir/snapValue/assign.

import type { ServerMessage } from "../../../shared/protocol/messages";
import { isRecord } from "../catalog/catalogRecord";
import { clone, isFiniteNumber, isWholeNumber, roundHalfEven } from "./bytes";
import type {
  ControlAssignment,
  DemoAssignment,
  DemoContext,
  FootswitchAssignment,
  ParamValue,
  SessionBlock,
  SessionModelParam,
} from "./types";

export const IR_BLOCK = "HD2_ImpulseResponse1024";
export const SPLIT_MODELS = new Set([
  "HD2_AppDSPFlowSplitAB",
  "HD2_AppDSPFlowSplitXOver",
  "HD2_AppDSPFlowSplitY",
  "HD2_AppDSPFlowSplitDyn",
]);
export const JOIN_MODEL = "HD2_AppDSPFlowJoin";
const ALLOWED_CONTROLLERS = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 18, 19]);

/** Selects the matches. */
function selectMatches(ctx: DemoContext, block: SessionBlock): boolean {
  const selected = ctx.state.selected;
  return isRecord(selected) && selected.dsp === block.dsp && selected.id === block.id;
}

/** Applies the value. */
function applyValue(
  context: DemoContext,
  block: SessionBlock,
  key: unknown,
  value: unknown,
  phase: string,
): ServerMessage[] | null {
  if (key === "@enabled") {
    const model = context.catalog.models?.[block.model] ?? {};
    if (!model.bypass || typeof value !== "boolean") return context.notice("Bypass is not available for this model.");
    context.editStart(block, key, phase);
    context.record(block).enabled = value;
    block.enabled = value;
    return null;
  }
  if (typeof key !== "string") return context.notice("Invalid demo parameter.");
  const model = context.catalog.models?.[block.model] ?? {};
  const param = (model.params ?? []).find((item) => item.id === key);
  if (!param) return context.notice("Invalid demo parameter.");
  if (param.kind === "switch") {
    if (typeof value !== "boolean") return context.notice("Invalid switch value.");
  } else if (!isFiniteNumber(value)) {
    return context.notice("Invalid parameter value.");
  }
  context.editStart(block, key, phase);
  if (isFiniteNumber(value)) {
    let clamped = value;
    if (typeof param.min === "number" && typeof param.max === "number") {
      clamped = Math.min(param.max, Math.max(param.min, clamped));
    }
    if (param.whole) clamped = roundHalfEven(clamped);
    context.record(block).values[key] = clamped;
    return null;
  }
  context.record(block).values[key] = value;
  return null;
}

/** Sets the value. */
function setValue(ctx: DemoContext, value: unknown): ServerMessage[] {
  const block = ctx.findBlock(value, true);
  if (!block) return ctx.notice("The block is not in the demo preset.");
  if (!isRecord(value) || !selectMatches(ctx, block)) {
    return ctx.notice("Select the block before editing its parameters.");
  }
  const key = value.key;
  const rawPhase = "phase" in value ? value.phase : "single";
  const phase = typeof rawPhase === "string" ? rawPhase : "";
  const started = applyValue(ctx, block, key, value.value, phase);
  if (started) return started;
  ctx.syncSelected();
  if (rawPhase === null || rawPhase === "single" || rawPhase === "end") ctx.commitEdit();
  return ctx.messages();
}

/** Implements the `modelNames` helper in the block actions module. */
function modelNames(ctx: DemoContext, symbol: string): boolean {
  return ctx.offeredModels().has(symbol);
}

/** Implements the `modelAction` helper in the block actions module. */
export function modelAction(ctx: DemoContext, value: unknown): ServerMessage[] {
  const block = ctx.findBlock(value, true);
  if (!block) return ctx.notice("The block is not in the demo preset.");
  const symbol = isRecord(value) ? value.symbol : undefined;
  if (typeof symbol !== "string" || !modelNames(ctx, symbol)) {
    return ctx.notice("The model is not in the local HX Edit catalog.");
  }
  const version = ctx.stereoVersion(symbol, value);
  if (symbol === block.model && (version === null || version === (block.stereo === true))) {
    return ctx.messages();
  }
  const replacement: SessionBlock = { ...block, model: symbol };
  if (version === null) delete replacement.stereo;
  else replacement.stereo = version;
  if (ctx.dspCost(block.dsp, replacement, undefined, block) > 75) {
    return ctx.notice("That model would exceed the demo’s simulated DSP budget of 75 units.");
  }
  ctx.beginEdit();
  block.model = symbol;
  if (version === null) delete block.stereo;
  else block.stereo = version;
  ctx.state.selected = { dsp: block.dsp, id: block.id };
  ctx.resetBlockSnapshots(block);
  ctx.syncSelected();
  ctx.commitEdit();
  return ctx.messages();
}

/** Sets the action. */
export function setAction(ctx: DemoContext, value: unknown): ServerMessage[] {
  return setValue(ctx, value);
}

/** Implements the `snapValueAction` helper in the block actions module. */
export function snapValueAction(ctx: DemoContext, value: unknown): ServerMessage[] {
  if (!isRecord(value) || !isWholeNumber(value.snapshot)) return ctx.notice("Invalid snapshot value.");
  const index = value.snapshot;
  const block = ctx.findBlock(value, true);
  if (!block || index < 0 || index >= ctx.state.snapshots.length) {
    return ctx.notice("The block or snapshot is not in the demo.");
  }
  if (!selectMatches(ctx, block)) return ctx.notice("Select the block before editing its snapshots.");
  const key = value.key;
  const newValue = value.value;
  if (key === "@enabled") {
    if (typeof newValue !== "boolean") return ctx.notice("Invalid bypass value.");
  } else {
    const model = ctx.catalog.models?.[block.model] ?? {};
    const param = typeof key === "string" ? (model.params ?? []).find((item) => item.id === key) : undefined;
    if (!param || typeof newValue === "boolean" || !isFiniteNumber(newValue)) {
      return ctx.notice("Invalid snapshot parameter.");
    }
    const clamped = clampParam(param, newValue);
    ctx.beginEdit();
    const record = ctx.record(block, index);
    record.values[String(key)] = clamped;
    applyIfCurrent(ctx, index);
    ctx.commitEdit();
    return ctx.messages();
  }
  ctx.beginEdit();
  ctx.record(block, index).enabled = newValue;
  applyIfCurrent(ctx, index);
  ctx.commitEdit();
  return ctx.messages();
}

/** Implements the `clampParam` helper in the block actions module. */
function clampParam(param: SessionModelParam, value: number): ParamValue {
  if (typeof param.min === "number" && typeof param.max === "number") {
    return Math.min(param.max, Math.max(param.min, value));
  }
  return value;
}

/** Applies the if current. */
function applyIfCurrent(ctx: DemoContext, index: number): void {
  if (index === ctx.state.snapshot) ctx.applySnapshot();
}

/** Implements the `captureAction` helper in the block actions module. */
export function captureAction(ctx: DemoContext, value: unknown): ServerMessage[] {
  const block = ctx.findBlock(value, true);
  const slot = isRecord(value) ? value.slot : undefined;
  const capture = ctx.state.captures.find((item) => item.slot === slot);
  const engine = (ctx.catalog.nam ?? [])[0];
  if (!block || !capture || !engine || !(engine in (ctx.catalog.models ?? {}))) {
    return ctx.notice("The capture or block is not in the demo library.");
  }
  if (block.model === engine && block.slot === slot) return ctx.messages();
  const replacement: SessionBlock = { ...block, model: engine };
  if (ctx.dspCost(block.dsp, replacement, undefined, block) > 75) {
    return ctx.notice("That capture would exceed the simulated DSP budget.");
  }
  ctx.beginEdit();
  block.model = engine;
  block.slot = Number(slot);
  ctx.state.selected = { dsp: block.dsp, id: block.id };
  ctx.resetBlockSnapshots(block);
  ctx.commitEdit();
  return ctx.messages();
}

/** Implements the `irAction` helper in the block actions module. */
export function irAction(ctx: DemoContext, value: unknown): ServerMessage[] {
  const block = ctx.findBlock(value, true);
  const slot = isRecord(value) ? value.slot : undefined;
  if (!block || !(IR_BLOCK in (ctx.catalog.models ?? {})) || !ctx.state.irs.some((item) => item.slot === slot)) {
    return ctx.notice("The IR or block is not in the demo library.");
  }
  if (block.model === IR_BLOCK && block.slot === slot) return ctx.messages();
  const replacement: SessionBlock = { ...block, model: IR_BLOCK };
  if (ctx.dspCost(block.dsp, replacement, undefined, block) > 75) {
    return ctx.notice("That IR would exceed the simulated DSP budget.");
  }
  ctx.beginEdit();
  block.model = IR_BLOCK;
  block.slot = Number(slot);
  block.enabled = true;
  ctx.state.selected = { dsp: block.dsp, id: block.id };
  ctx.resetBlockSnapshots(block);
  ctx.commitEdit();
  return ctx.messages();
}

/** Implements the `assignmentError` helper in the block actions module. */
function assignmentError(
  assignment: DemoAssignment,
  field: string,
  key: unknown,
  value: unknown,
  ctx: DemoContext,
): string | null {
  if (field === "fsIndex" || field === "fsColor" || field === "fsCc") {
    return applyFootswitchNumber(assignment, field, value, ctx);
  }
  if (field === "fsLabel") {
    if (typeof value !== "string" || value.length > 16 || /[^\x20-\x7e]/.test(value)) {
      return "The footswitch label must be at most 16 ASCII characters.";
    }
    assignment.footswitch.label = value;
    return null;
  }
  if (field === "fsMomentary") {
    if (typeof value !== "boolean") return "Invalid footswitch mode.";
    assignment.footswitch.momentary = value;
    return null;
  }
  if (typeof key !== "string" || !(key in assignment.controls)) return controllerError(field);
  if (field === "controller") {
    if (typeof value === "number" && Number.isInteger(value) && ALLOWED_CONTROLLERS.has(value)) {
      assignment.controls[key] = { ...(assignment.controls[key] as ControlAssignment), controller: value };
      return null;
    }
    return "Invalid demo controller.";
  }
  if (field === "min" || field === "max") {
    if (!isFiniteNumber(value) || value < 0 || value > 1) return "Invalid control value.";
    assignment.controls[key] = { ...(assignment.controls[key] as ControlAssignment), [field]: value };
    return null;
  }
  if (field === "cc") {
    if (!isWholeNumber(value) || value < 0 || value > 127) return "Invalid CC number.";
    assignment.controls[key] = { ...(assignment.controls[key] as ControlAssignment), cc: value };
    return null;
  }
  return "That assignment is not available in demo mode.";
}

/** Returns the footswitch number message. */
function footswitchNumberMessage(field: string): string {
  if (field === "fsIndex") return "Choose a demo footswitch between 1 and 12.";
  return field === "fsColor" ? "Invalid LED color." : "Invalid CC number.";
}

/** Applies the footswitch number. */
function applyFootswitchNumber(
  assignment: DemoAssignment,
  field: string,
  value: unknown,
  ctx: DemoContext,
): string | null {
  if (!isWholeNumber(value)) return footswitchNumberMessage(field);
  if (field === "fsIndex" && (value < 1 || value > 12)) return footswitchNumberMessage(field);
  if (field === "fsColor" && (value < 0 || value >= (ctx.catalog.ledColors ?? []).length))
    return footswitchNumberMessage(field);
  if (field === "fsCc" && (value < 0 || value > 127)) return footswitchNumberMessage(field);
  const fieldKey = field === "fsIndex" ? "index" : field === "fsColor" ? "color" : "cc";
  assignment.footswitch[fieldKey] = value;
  return null;
}

/** Implements the `controllerError` helper in the block actions module. */
function controllerError(field: string): string {
  if (field === "controller") return "Invalid demo controller.";
  if (field === "min" || field === "max") return "Invalid control value.";
  if (field === "cc") return "Invalid CC number.";
  return "That assignment is not available in demo mode.";
}

/** Implements the `prepareAssignment` helper in the block actions module. */
function prepareAssignment(
  ctx: DemoContext,
  value: unknown,
): { block: SessionBlock; assignment: DemoAssignment } | ServerMessage[] {
  if (!isRecord(value)) return ctx.notice("Invalid demo assignment.");
  const block = ctx.findBlock(value, false);
  if (!block || !selectMatches(ctx, block)) return ctx.notice("Select the block before editing its assignments.");
  const copied = isRecord(ctx.state.assign) ? (clone(ctx.state.assign) as DemoAssignment) : null;
  if (!copied || copied.id !== block.id || copied.dsp !== block.dsp) {
    return ctx.notice("The block’s assignments are unavailable.");
  }
  if (!isRecord(copied.controls)) copied.controls = {};
  if (!isRecord(copied.footswitch)) {
    copied.footswitch = {
      index: null,
      color: 0,
      label: "",
      momentary: false,
      enabled: true,
      cc: 0,
    } as FootswitchAssignment;
  }
  return { block, assignment: copied };
}

/** Implements the `assignAction` helper in the block actions module. */
export function assignAction(ctx: DemoContext, value: unknown): ServerMessage[] {
  const prepared = prepareAssignment(ctx, value);
  if (Array.isArray(prepared)) return prepared;
  if (!isRecord(value) || typeof value.field !== "string") {
    return ctx.notice("That assignment is not available in demo mode.");
  }
  const error = assignmentError(prepared.assignment, value.field, value.key, value.value, ctx);
  if (error) return ctx.notice(error);
  ctx.beginEdit();
  ctx.demoAssignments[ctx.identity(prepared.block)] = clone(prepared.assignment);
  ctx.state.assign = clone(prepared.assignment);
  ctx.commitEdit();
  return ctx.messages();
}
