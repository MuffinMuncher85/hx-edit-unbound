// Read side of the controller/footswitch assignment codec: parse, forBlock and controlsFor.

import {
  ASSIGNMENTS_SECTION,
  DSP_COUNT,
  GRID_SIZE,
  K_BLOCK,
  K_BYPASS,
  K_GLOBAL,
  K_MAX,
  K_MIN,
  K_PLACE,
  K_TARGET,
  K_TARGET_PARAM,
  K_TARGET_PATH,
  K_TARGET_SETTING,
  MIDI_CC_SOURCE,
  end,
  flatBlock,
  gridBlock,
  midiCc,
  paramCount,
  whole,
  type AssignmentKind,
  type ParameterControl,
  type ParsedAssignment,
} from "./helixAssignShared";
import type { WireMap } from "./wireMsgpack";

/** Implements the `parse` operation. */
export function parse(sections: unknown): ParsedAssignment[] {
  const found: ParsedAssignment[] = [];
  if (!(sections instanceof Map)) return found;
  const bySource = sections.get(ASSIGNMENTS_SECTION);
  if (!Array.isArray(bySource)) return found;
  bySource.forEach((entries, source) => {
    if (source === 0 || !Array.isArray(entries)) return;
    for (const item of entries) {
      const parsed = parseItem(item, source);
      if (parsed) found.push(parsed);
    }
  });
  return found;
}

/** Parses the item. */
function parseItem(item: unknown, source: number): ParsedAssignment | null {
  if (!(item instanceof Map)) return null;
  const inner = item.get(1);
  if (!(inner instanceof Map)) return null;
  const block = inner.get(K_BLOCK);
  if (!whole(block) || block < 0) return null;
  const target = inner.get(K_TARGET);
  const setting = target instanceof Map && target.get(K_TARGET_SETTING) === true;
  const bypass = inner.has(K_BYPASS) ? inner.get(K_BYPASS) : null;
  const globalTarget = inner.has(K_GLOBAL) ? inner.get(K_GLOBAL) : null;
  const kind = assignmentKind(inner, target, bypass, globalTarget);
  if (!kind) return null;
  const path = target instanceof Map ? target.get(K_TARGET_PATH) : null;
  const dsp = whole(path) && path >= 0 && path < DSP_COUNT ? path : Math.floor(block / GRID_SIZE);
  const min = end(inner.get(K_MIN)) ?? 0.0;
  const max = end(inner.get(K_MAX)) ?? 1.0;
  return {
    kind: kind.kind,
    source,
    block,
    dsp,
    grid: block % GRID_SIZE,
    param: kind.param,
    setting,
    min,
    max,
    cc: source === MIDI_CC_SOURCE ? midiCc(inner) : null,
    bypass,
    global: globalTarget,
    place: item.get(K_PLACE) ?? null,
    entry: inner,
  };
}

/** Implements the `assignmentKind` helper in the helix assign module. */
function assignmentKind(
  inner: WireMap,
  target: unknown,
  bypass: unknown,
  globalTarget: unknown,
): { kind: AssignmentKind; param: number | null } | null {
  if (inner.has(K_BYPASS)) {
    return whole(bypass) && bypass >= 0 ? { kind: "bypass", param: null } : null;
  }
  if (target instanceof Map) {
    const param = target.get(K_TARGET_PARAM);
    if (whole(param) && param >= 0) return { kind: "param", param };
  }
  if (inner.has(K_GLOBAL) && whole(globalTarget) && globalTarget >= 0) {
    return { kind: "global", param: null };
  }
  return null;
}

/** Implements the `forBlock` helper in the helix assign module. */
export function forBlock(sections: unknown, flat: unknown): ParsedAssignment[] {
  const block = flatBlock(flat);
  if (block === null) return [];
  return parse(sections).filter((item) => item.block === block);
}

/** Implements the `controlsFor` helper in the helix assign module. */
export function controlsFor(
  sections: unknown,
  dsp: unknown,
  gridIndex: unknown,
  params: unknown,
): Map<number, ParameterControl> {
  const count = paramCount(params);
  const block = gridBlock(dsp, gridIndex);
  const controls = new Map<number, ParameterControl>();
  if (block === null || count === null || count < 0) return controls;
  for (let index = 0; index < count; index++) {
    controls.set(index, { controller: 0, min: 0.0, max: 1.0, cc: 0 });
  }
  for (const assignment of parse(sections)) {
    if (assignment.kind !== "param" || assignment.setting) continue;
    if (assignment.block !== block) continue;
    const index = assignment.param;
    if (index === null || index < 0 || index >= count) continue;
    controls.set(index, {
      controller: assignment.source,
      min: assignment.min,
      max: assignment.max,
      cc: assignment.cc !== null ? assignment.cc : 0,
    });
  }
  return controls;
}

export * from "./helixAssignShared";
export * from "./helixAssignWrite";
