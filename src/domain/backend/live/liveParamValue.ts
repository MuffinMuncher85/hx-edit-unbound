// The page's parameter values as the unit stores them, and the current snapshot's record bookkeeping.

import { blockModel } from "../helix/helixBlob";
import { setSnapshotEnabled, setSnapshotValue, snapshotIndex, snapshotRecord } from "../helix/helixSnapshots";
import type { SessionBlock } from "../session/types";
import { entryOf, gridIndexOf } from "./liveBlobRead";
import { GRAMMAR_SWITCHES, parametersOf } from "./liveModels";
import { LiveError, type LiveHost } from "./liveTypes";

export interface TypedParam {
  index: number;
  value: boolean | number;
}

/** Returns the param unit value. */
export function paramUnitValue(host: LiveHost, block: SessionBlock, key: string, value: unknown): TypedParam {
  const entry = entryOf(host.sections, block);
  if (!(entry instanceof Map)) throw new LiveError("That block is not in the unit’s preset.");
  const model = host.catalog.models?.[block.model] ?? {};
  const param = (model.params ?? []).find((item) => item.id === key);
  if (!param) throw new LiveError("That parameter is not on this model.");
  const names = parametersOf(host.models, blockModel(entry));
  const switchIndex = GRAMMAR_SWITCHES.indexOf(key as (typeof GRAMMAR_SWITCHES)[number]);
  if (switchIndex >= 0) {
    if (typeof value !== "boolean") throw new LiveError("Invalid switch value.");
    return { index: names.length + switchIndex, value };
  }
  if (!names.includes(key)) throw new LiveError("The unit does not keep that parameter.");
  const index = names.indexOf(key);
  if (param.kind === "switch") {
    if (typeof value !== "boolean") throw new LiveError("Invalid switch value.");
    return { index, value };
  }
  return { index, value: numericParamValue(param, value) };
}

/** Returns the numeric param value. */
export function numericParamValue(param: { min?: number; max?: number; whole?: boolean }, value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new LiveError("Invalid parameter value.");
  let typed = value;
  if (typeof param.min === "number" && typeof param.max === "number") {
    typed = Math.min(param.max, Math.max(param.min, typed));
  }
  return param.whole ? Math.round(typed) : typed;
}

/** Returns the remember snapshot value. */
export function rememberSnapshotValue(
  host: LiveHost,
  block: SessionBlock,
  key: string,
  index: number | null,
  value: boolean | number,
): void {
  const current = host.state.snapshot ?? snapshotIndex(host.sections);
  const position = gridIndexOf(block);
  if (position === null) return;
  if (key === "@enabled") {
    setSnapshotEnabled(host.sections, current, block.dsp, position, Boolean(value));
    return;
  }
  if (index === null) return;
  const record = snapshotRecord(host.sections, block.dsp, position, index);
  if (record) setSnapshotValue(host.sections, current, record.row, value);
}
