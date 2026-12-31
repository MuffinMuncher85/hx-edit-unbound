// Reading the unit's assignment tables into the page's selected-block assignment state.

import {
  MIDI_CC_SOURCE,
  controlsFor,
  footswitchForSource,
  forBlock,
  type ParameterControl,
} from "../helix/helixAssign";
import { isRecord } from "../catalog/catalogRecord";
import { clone } from "../session/bytes";
import type {
  ControlAssignment,
  DemoAssignment,
  FootswitchAssignment,
  ParamValue,
  SessionBlock,
  SessionModelParam,
} from "../session/types";
import { assignmentBlock, assignmentParams, flatOf, readSwitch, type AssignmentContext } from "./liveAssignmentShared";
import type { LiveHost } from "./liveTypes";
import { gridIndexOf } from "./liveBlobRead";

const DEFAULT_CONTROL: ParameterControl = { controller: 0, min: 0.0, max: 1.0, cc: 0 };

/** Applies the assignment state. */
export function applyAssignmentState(ctx: AssignmentContext): void {
  const host = ctx.host;
  const assignment = host.state.assign;
  const block = assignmentBlock(host);
  if (!assignment || typeof assignment !== "object" || !block) return;
  const params = assignmentParams(host, block);
  const flat = flatOf(block);
  const grid = gridIndexOf(block);
  if (flat === null || grid === null) return;
  const controls = controlsFor(host.sections, block.dsp, grid, params.length);
  assignment.controls = readControls(params, controls);
  assignment.snapshots = readSnapshots(host, block);
  assignment.footswitch = readFootswitch(ctx, flat);
  host.state.assign = assignment;
}

/** Reads the controls. */
function readControls(
  params: SessionModelParam[],
  controls: Map<number, ParameterControl>,
): Record<string, ControlAssignment> {
  const result: Record<string, ControlAssignment> = {};
  params.forEach((param, index) => {
    const control = controls.get(index) ?? DEFAULT_CONTROL;
    result[String(param.id)] = {
      controller: control.controller,
      min: control.min,
      max: control.max,
      cc: control.cc,
      snapshotOff: false,
    };
  });
  return result;
}

/** Reads the snapshots. */
function readSnapshots(host: LiveHost, block: SessionBlock): DemoAssignment["snapshots"] {
  const identity = host.identity(block);
  return host.snapshotValues.map((row) => {
    const found = isRecord(row) ? row[identity] : undefined;
    const record: Record<string, unknown> = isRecord(found) ? found : {};
    const enabled = record.enabled;
    const values = isRecord(record.values) ? clone(record.values) : {};
    return {
      on: enabled === undefined ? true : Boolean(enabled),
      values: values as Record<string, ParamValue>,
    };
  });
}

/** Sets the bypass source. */
function setBypassSource(footswitch: FootswitchAssignment, source: number, cc: number | null): void {
  const number = footswitchForSource(source);
  if (number !== null) {
    footswitch.index = number;
    footswitch.cc = cc ?? 0;
    return;
  }
  if (source === MIDI_CC_SOURCE) footswitch.cc = cc ?? 0;
}

/** Reads the footswitch. */
function readFootswitch(ctx: AssignmentContext, flat: number): FootswitchAssignment {
  const footswitch: FootswitchAssignment = {
    index: null,
    label: "",
    color: 0,
    momentary: false,
    enabled: true,
    cc: 0,
  };
  for (const item of forBlock(ctx.host.sections, flat)) {
    if (item.kind === "bypass") setBypassSource(footswitch, item.source, item.cc);
  }
  if (footswitch.index !== null) {
    const found = readSwitch(ctx, footswitch.index);
    footswitch.label = found.label || "";
    footswitch.color = found.color || 0;
    footswitch.momentary = Boolean(found.momentary);
  }
  return footswitch;
}
