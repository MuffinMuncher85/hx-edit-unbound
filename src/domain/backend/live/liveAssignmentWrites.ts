// Writing controller ranges, bypass footswitches and MIDI bypasses into the unit's assignment tables.

import {
  ASSIGNMENTS_SECTION,
  BYPASS_TARGET,
  K_BLOCK,
  K_BYPASS,
  K_CC,
  K_FLAG,
  K_KIND,
  K_MAX,
  K_MIN,
  K_PLACE,
  K_SOURCE,
  K_TARGET_TYPE,
  MIDI_CC_SOURCE,
  assignBypass,
  ensureSource,
  footswitchForSource,
  forBlock,
  nextPlace,
  setBypassFootswitch,
  setController,
} from "../helix/helixAssign";
import type { WireMap } from "../helix/wireTypes";
import type { ServerMessage } from "../../../shared/protocol/messages";
import type { ControlAssignment, SessionBlock, SessionModelParam } from "../session/types";
import { TABLE_FAILURE, assignmentParams, pushAssignment, type AssignmentContext } from "./liveAssignmentShared";
import type { LiveHost } from "./liveTypes";

/** Implements the `controllerField` helper in the live assignment writes module. */
export function controllerField(
  ctx: AssignmentContext,
  block: SessionBlock,
  grid: number,
  value: Record<string, unknown>,
  previous: Uint8Array,
): ServerMessage[] {
  const host = ctx.host;
  const params = assignmentParams(host, block);
  const index = paramIndex(params, value.key);
  if (index === null) return host.notice("That control is not on this block.");
  const current = currentControl(host, value.key);
  const failure = applyControllerChange(host, block, grid, index, params, current, value);
  if (failure) return host.notice(failure);
  return pushAssignment(ctx, previous);
}

/** Implements the `paramIndex` helper in the live assignment writes module. */
function paramIndex(params: SessionModelParam[], key: unknown): number | null {
  const index = params.findIndex((param) => param.id === key);
  return index < 0 ? null : index;
}

/** Implements the `currentControl` helper in the live assignment writes module. */
function currentControl(host: LiveHost, key: unknown): Partial<ControlAssignment> {
  const controls = host.state.assign?.controls;
  if (!controls || typeof controls !== "object" || typeof key !== "string") return {};
  return controls[key] ?? {};
}

/** Applies the controller change. */
function applyControllerChange(
  host: LiveHost,
  block: SessionBlock,
  grid: number,
  index: number,
  params: SessionModelParam[],
  current: Partial<ControlAssignment>,
  value: Record<string, unknown>,
): string | null {
  const field = value.field;
  if (field === "controller") {
    return changeController(host, block, grid, index, params, current, value.value);
  }
  if (field === "min" || field === "max") {
    return changeRange(host, block, grid, index, params, current, field, value.value);
  }
  return changeCc(host, block, grid, index, params, current, value.value);
}

/** Implements the `changeController` helper in the live assignment writes module. */
function changeController(
  host: LiveHost,
  block: SessionBlock,
  grid: number,
  index: number,
  params: SessionModelParam[],
  current: Partial<ControlAssignment>,
  next: unknown,
): string | null {
  if (typeof next !== "number" || !Number.isInteger(next) || next < 0 || next > 19) {
    return "Invalid controller.";
  }
  const ok = setController(host.sections, block.dsp, grid, index, params, next, {
    min: current.min,
    max: current.max,
    cc: next === MIDI_CC_SOURCE ? current.cc : undefined,
  });
  return ok ? null : TABLE_FAILURE;
}

/** Implements the `changeRange` helper in the live assignment writes module. */
function changeRange(
  host: LiveHost,
  block: SessionBlock,
  grid: number,
  index: number,
  params: SessionModelParam[],
  current: Partial<ControlAssignment>,
  field: "min" | "max",
  next: unknown,
): string | null {
  const source = current.controller ?? 0;
  if (source === 0) return "Assign a controller before setting its range.";
  if (typeof next !== "number") return "Invalid control value.";
  const lower = field === "min" ? next : current.min;
  const upper = field === "max" ? next : current.max;
  if (typeof lower !== "number" || typeof upper !== "number" || lower > upper) {
    return "The controller range is not valid.";
  }
  const ok = setController(host.sections, block.dsp, grid, index, params, source, {
    min: lower,
    max: upper,
    cc: source === MIDI_CC_SOURCE ? current.cc : undefined,
  });
  return ok ? null : TABLE_FAILURE;
}

/** Implements the `changeCc` helper in the live assignment writes module. */
function changeCc(
  host: LiveHost,
  block: SessionBlock,
  grid: number,
  index: number,
  params: SessionModelParam[],
  current: Partial<ControlAssignment>,
  next: unknown,
): string | null {
  const source = current.controller ?? 0;
  if (source !== MIDI_CC_SOURCE) return "Choose MIDI CC as the controller first.";
  if (typeof next !== "number" || !Number.isInteger(next) || next < 0 || next > 127) {
    return "Invalid CC number.";
  }
  const ok = setController(host.sections, block.dsp, grid, index, params, source, {
    min: current.min,
    max: current.max,
    cc: next,
  });
  return ok ? null : TABLE_FAILURE;
}

/** Implements the `bypassIndexField` helper in the live assignment writes module. */
export function bypassIndexField(
  ctx: AssignmentContext,
  flat: number,
  value: Record<string, unknown>,
  previous: Uint8Array,
): ServerMessage[] {
  const host = ctx.host;
  const next = value.value;
  if (typeof next !== "number" || !Number.isInteger(next) || next < 1 || next > 11) {
    return host.notice("Choose a Helix Floor footswitch from 1 to 11.");
  }
  for (const item of forBlock(host.sections, flat)) {
    const number = footswitchForSource(item.source);
    if (item.kind === "bypass" && number !== null && number !== next) {
      setBypassFootswitch(host.sections, flat, number, false);
    }
  }
  const ok = setBypassFootswitch(host.sections, flat, next, true);
  if (!ok) return host.notice("The unit cannot put that bypass on the footswitch.");
  return pushAssignment(ctx, previous);
}

/** Implements the `midiBypassField` helper in the live assignment writes module. */
export function midiBypassField(
  ctx: AssignmentContext,
  flat: number,
  value: Record<string, unknown>,
  previous: Uint8Array,
): ServerMessage[] {
  const next = value.value;
  if (typeof next !== "number" || !Number.isInteger(next) || next < 0 || next > 127) {
    return ctx.host.notice("Invalid CC number.");
  }
  if (!setMidiBypass(ctx.host.sections, flat, next)) {
    return ctx.host.notice(TABLE_FAILURE);
  }
  return pushAssignment(ctx, previous);
}

/** Implements the `midiBypassOf` helper in the live assignment writes module. */
function midiBypassOf(entries: unknown[], flat: number): WireMap | null {
  for (const item of entries) {
    if (!(item instanceof Map)) continue;
    const inner = item.get(1);
    if (!(inner instanceof Map) || inner.get(K_BLOCK) !== flat || !inner.has(K_BYPASS)) continue;
    return inner as WireMap;
  }
  return null;
}

/** Sets the MIDI bypass. */
export function setMidiBypass(sections: WireMap, flat: number, cc: number): boolean {
  let bySource = sections.get(ASSIGNMENTS_SECTION);
  if (bySource === null || bySource === undefined) {
    bySource = [];
    sections.set(ASSIGNMENTS_SECTION, bySource);
  }
  if (!Array.isArray(bySource)) return false;
  if (cc === 0) return assignBypass(sections, flat, MIDI_CC_SOURCE, false);
  const entries = ensureSource(bySource, MIDI_CC_SOURCE);
  if (!entries) return false;
  const existing = midiBypassOf(entries, flat);
  if (existing) {
    existing.set(K_KIND, cc);
    existing.set(K_CC, cc);
  } else {
    const inner: WireMap = new Map<unknown, unknown>([
      [K_SOURCE, MIDI_CC_SOURCE],
      [K_KIND, cc],
      [K_MIN, null],
      [K_MAX, null],
      [K_TARGET_TYPE, 2],
      [K_BLOCK, flat],
      [K_BYPASS, BYPASS_TARGET],
      [K_CC, cc],
      [K_FLAG, false],
    ]);
    entries.push(
      new Map<unknown, unknown>([
        [K_PLACE, nextPlace(entries)],
        [1, inner],
      ]),
    );
  }
  sections.set(ASSIGNMENTS_SECTION, bySource);
  return true;
}
