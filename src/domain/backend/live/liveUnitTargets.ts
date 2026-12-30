// Resolves live block controls and unit notifications to the unit's parameter and bypass addresses.

import { blockModel } from "../helix/helixBlob";
import type { SessionBlock } from "../session/types";
import { entryOf, gridIndexOf } from "./liveBlobRead";
import { GRAMMAR_SWITCHES, parametersOf } from "./liveModels";
import { paramUnitValue } from "./liveParamValue";
import type { ControlTarget, UnitChange } from "./liveSyncTypes";
import type { LiveHost } from "./liveTypes";

export interface ResolvedControl {
  target: ControlTarget;
  value: boolean | number;
  float: boolean;
}

/** Returns the unit slot for a block. */
function blockSlot(block: SessionBlock): number | null {
  const place = gridIndexOf(block);
  if (place === null) return null;
  return block.dsp * 20 + place;
}

/** Resolves one editable control to its unit write shape, or null for a full-buffer action. */
export function resolveControl(
  host: LiveHost,
  block: SessionBlock,
  key: string,
  value: unknown,
): ResolvedControl | null {
  if (key === "@stereo") return null;
  if (key === "@enabled") {
    if (typeof value !== "boolean") return null;
    const model = host.catalog.models?.[block.model] ?? {};
    if (!model.bypass || String(block.id).startsWith("input") || String(block.id).startsWith("output")) return null;
    const slot = blockSlot(block);
    if (slot === null) return null;
    return {
      target: { dsp: block.dsp, id: String(block.id), key, kind: "bypass", wireBlock: slot },
      value,
      float: false,
    };
  }
  try {
    const typed = paramUnitValue(host, block, key, value);
    const slot = blockSlot(block);
    if (slot === null) return null;
    const param = host.catalog.models?.[block.model]?.params?.find((item) => item.id === key);
    return {
      target: { dsp: block.dsp, id: String(block.id), key, kind: "param", paramIndex: typed.index, wireBlock: slot },
      value: typed.value,
      float: typeof typed.value === "number" && param?.whole !== true,
    };
  } catch {
    return null;
  }
}

/** Resolves the current target for a block and parameter key. */
export function controlTargetOf(host: LiveHost, block: SessionBlock, key: string): ControlTarget | null {
  const value = key === "@enabled" ? (block.enabled ?? true) : (block.values?.[key] ?? 0);
  return resolveControl(host, block, key, value)?.target ?? null;
}

/** Resolves a unit change to its block and parameter key. */
export function unitControlLocation(host: LiveHost, change: UnitChange): { block: SessionBlock; key: string } | null {
  if (change.kind !== "value" && change.kind !== "bypass") return null;
  const block = host.state.blocks.find((item) => blockSlot(item) === change.slot);
  if (block === undefined) return null;
  if (change.kind === "bypass") {
    const id = String(block.id);
    return id.startsWith("input") || id.startsWith("output") ? null : { block, key: "@enabled" };
  }
  const key = unitParameterKey(host, block, change.index);
  return key === null ? null : { block, key };
}

/** Returns the editor key for a unit parameter index. */
function unitParameterKey(host: LiveHost, block: SessionBlock, index: number): string | null {
  const entry = entryOf(host.sections, block);
  if (!(entry instanceof Map)) return null;
  const names = parametersOf(host.models, blockModel(entry as never));
  if (index < names.length) return names[index] ?? null;
  return GRAMMAR_SWITCHES[index - names.length] ?? null;
}
