// Snapshot-value records for a block (demo_session._reset_block_snapshots).

import { clone } from "./bytes";
import { defaultValues } from "./demoState";
import type { DemoContext, SessionBlock, SnapshotBlockRecord } from "./types";

/** Implements the `shiftValues` helper in the snapshots module. */
function shiftValues(
  record: SnapshotBlockRecord,
  model: { params?: { id?: string; default?: number | boolean | string | null; min?: number; max?: number }[] },
  index: number,
): void {
  for (const param of model.params ?? []) {
    if (!param.id) continue;
    const value = param.default ?? record.values[param.id];
    if (typeof value !== "number" || typeof param.min !== "number" || typeof param.max !== "number") continue;
    record.values[param.id] = Math.min(param.max, Math.max(param.min, value + (param.max - param.min) * index * 0.06));
  }
}

/** Resets the snapshots for block. */
export function resetSnapshotsForBlock(ctx: DemoContext, block: SessionBlock): void {
  const model = ctx.catalog.models?.[block.model] ?? {};
  const defaults = defaultValues(model);
  for (let index = 0; index < ctx.snapshotValues.length; index += 1) {
    const records = ctx.snapshotValues[index];
    if (!records) continue;
    const record: SnapshotBlockRecord = {
      enabled: block.enabled ?? true,
      values: clone(defaults),
    };
    if (index > 0) shiftValues(record, model, index);
    records[ctx.identity(block)] = record;
  }
}
