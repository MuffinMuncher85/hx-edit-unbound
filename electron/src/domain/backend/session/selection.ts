// Selected-block assignment records and the catalog's offered model list.

import { clone } from "./bytes";
import type {
  ControlAssignment,
  DemoAssignment,
  DemoContext,
  FootswitchAssignment,
  ParamValue,
  SessionBlock,
  SessionCatalog,
  SnapshotBlockRecord,
} from "./types";

/** Implements the `defaultControls` helper in the selection module. */
export function defaultControls(params: readonly { id?: string }[]): Record<string, ControlAssignment> {
  const controls: Record<string, ControlAssignment> = {};
  for (const param of params) {
    if (param.id) controls[param.id] = { controller: 19, min: 0, max: 1, cc: 0 };
  }
  return controls;
}

/** Applies the saved controls. */
export function applySavedControls(controls: Record<string, ControlAssignment>, saved: DemoAssignment): void {
  if (!saved.controls || typeof saved.controls !== "object") return;
  for (const [key, item] of Object.entries(saved.controls)) {
    if (key in controls && item && typeof item === "object") controls[key] = clone(item) as ControlAssignment;
  }
}

/** Implements the `assignmentSnapshots` helper in the selection module. */
export function assignmentSnapshots(
  ctx: DemoContext,
  block: SessionBlock,
): { on: boolean; values: Record<string, ParamValue> }[] {
  const snapshots: { on: boolean; values: Record<string, ParamValue> }[] = [];
  for (let index = 0; index < ctx.state.snapshots.length; index += 1) {
    const value: SnapshotBlockRecord = ctx.record(block, index);
    snapshots.push({ on: value.enabled, values: clone(value.values) });
  }
  return snapshots;
}

/** Implements the `footswitchFor` helper in the selection module. */
export function footswitchFor(saved: DemoAssignment): FootswitchAssignment {
  const defaults: FootswitchAssignment = {
    index: null,
    color: 0,
    label: "",
    momentary: false,
    enabled: true,
    cc: 0,
  };
  if (!saved.footswitch || typeof saved.footswitch !== "object") return defaults;
  const merged = { ...defaults, ...clone(saved.footswitch) };
  merged.index = saved.footswitch.index ?? null;
  return merged as FootswitchAssignment;
}

/** Implements the `offeredModelsFromCatalog` helper in the selection module. */
export function offeredModelsFromCatalog(catalog: SessionCatalog): Set<string> {
  const offered = new Set<string>();
  for (const group of catalog.lists ?? []) {
    for (const folder of group.folders ?? []) addFolderModels(offered, folder);
  }
  if (offered.size > 0) return offered;
  for (const [symbol, model] of Object.entries(catalog.models ?? {})) {
    if (model.key && symbol !== "HD2_In" && symbol !== "HD2_Out") offered.add(symbol);
  }
  return offered;
}

/** Adds the folder models. */
function addFolderModels(offered: Set<string>, folder: { models?: string[] }): void {
  for (const symbol of folder.models ?? []) offered.add(symbol);
}
