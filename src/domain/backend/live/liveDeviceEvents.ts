// Decodes the Helix notification families verified on a connected Floor into value/bypass changes.

import {
  K_BLOCK,
  K_ENABLED,
  K_NOTIFY_DSP,
  K_NOTIFY_EVENT,
  K_NOTIFY_PAYLOAD,
  K_PARAM_INDEX,
  K_SEQ,
  K_VALUE,
  NOTIFY_EVENT_BYPASS,
  NOTIFY_EVENT_COMPLETION,
  NOTIFY_EVENT_PARAM,
  NOTIFY_EVENT_PRESET_LOADED,
} from "../usb/constants";
import { isUsbMap, mapGet, type UsbMap, type UsbValue } from "../usb/types";
import { blockModel, encode } from "../helix/helixBlob";
import type { WireMap } from "../helix/wireTypes";
import type { SessionBlock } from "../session/types";
import { entryOf, gridIndexOf } from "./liveBlobRead";
import { applyValueKey } from "./liveBlockActions";
import { GRAMMAR_SWITCHES, parametersOf } from "./liveModels";
import type { LiveHost } from "./liveTypes";

/** One decoded unit-originated event; unknown keeps the caller on its reconcile path. */
export type UnitChange =
  | { kind: "value"; slot: number; index: number; value: boolean | number }
  | { kind: "bypass"; slot: number; value: boolean }
  | { kind: "presetLoaded" }
  | { kind: "completion"; requestSeq?: number }
  | { kind: "unknown"; eventId: number };

/** Returns the map carried inside the notify envelope's nested 0x6a payload. */
function innerPayload(raw: UsbMap): UsbMap | null {
  const outer = mapGet(raw, K_NOTIFY_PAYLOAD);
  if (!isUsbMap(outer)) return null;
  const inner = mapGet(outer, K_NOTIFY_PAYLOAD);
  return isUsbMap(inner) ? inner : outer;
}

/** Parses one raw notify-stream message into a typed unit change. */
export function parseUnitNotice(raw: unknown): UnitChange {
  if (!isUsbMap(raw)) return { kind: "unknown", eventId: -1 };
  const eventId = mapGet(raw, K_NOTIFY_EVENT);
  if (typeof eventId !== "number") return { kind: "unknown", eventId: -1 };
  if (eventId === NOTIFY_EVENT_PRESET_LOADED) return { kind: "presetLoaded" };
  if (eventId === NOTIFY_EVENT_COMPLETION) return completionChange(mapGet(raw, K_NOTIFY_PAYLOAD));
  if (eventId !== NOTIFY_EVENT_PARAM && eventId !== NOTIFY_EVENT_BYPASS) return { kind: "unknown", eventId };
  const inner = innerPayload(raw);
  if (inner === null) return { kind: "unknown", eventId };
  const slot = mapGet(inner, K_BLOCK);
  if (typeof slot !== "number" || !Number.isInteger(slot)) return { kind: "unknown", eventId };
  if (eventId === NOTIFY_EVENT_BYPASS) return bypassChange(inner, eventId, slot);
  return paramChange(inner, eventId, slot);
}

/** Parses a completed request notification. */
function completionChange(payload: UsbValue | undefined): UnitChange {
  if (!isUsbMap(payload)) return { kind: "completion" };
  const seq = mapGet(payload, K_SEQ);
  return typeof seq === "number" ? { kind: "completion", requestSeq: seq } : { kind: "completion" };
}

/** Parses a bypass change. */
function bypassChange(inner: UsbMap, eventId: number, slot: number): UnitChange {
  const value = mapGet(inner, K_ENABLED);
  if (typeof value !== "boolean") return { kind: "unknown", eventId };
  return { kind: "bypass", slot, value };
}

/** Parses a parameter change; only a model parameter (the 0x1d flag true) is trusted. */
function paramChange(inner: UsbMap, eventId: number, slot: number): UnitChange {
  if (mapGet(inner, K_NOTIFY_DSP) !== true) return { kind: "unknown", eventId };
  const index = mapGet(inner, K_PARAM_INDEX);
  const value = mapGet(inner, K_VALUE);
  if (typeof index !== "number" || !Number.isInteger(index)) return { kind: "unknown", eventId };
  if (typeof value !== "boolean" && typeof value !== "number") return { kind: "unknown", eventId };
  return { kind: "value", slot, index, value };
}

/** Returns the block whose unit slot matches the notification position. */
function blockAtSlot(host: LiveHost, slot: number): SessionBlock | null {
  return (
    host.state.blocks.find((block) => {
      const place = gridIndexOf(block);
      return place !== null && block.dsp * 20 + place === slot;
    }) ?? null
  );
}

/** Returns the editor parameter key for the unit's parameter index on a block. */
function paramKeyAt(host: LiveHost, block: SessionBlock, index: number): string | null {
  const entry = entryOf(host.sections, block);
  if (!(entry instanceof Map)) return null;
  const names = parametersOf(host.models, blockModel(entry as WireMap));
  if (index < names.length) return names[index] ?? null;
  return GRAMMAR_SWITCHES[index - names.length] ?? null;
}

/** Applies one verified value or bypass notification to the session without writing back. */
export function applyUnitControl(host: LiveHost, change: UnitChange): boolean {
  if (change.kind !== "value" && change.kind !== "bypass") return false;
  const block = blockAtSlot(host, change.slot);
  if (block === null) return false;
  const entry = entryOf(host.sections, block);
  if (!(entry instanceof Map)) return false;
  const key = change.kind === "bypass" ? "@enabled" : paramKeyAt(host, block, change.index);
  if (key === null) return false;
  try {
    applyValueKey(host, block, entry, key, change.value);
  } catch {
    return false;
  }
  host.blob = encode(host.magic, host.sections, host.blob);
  host.currentPreset.modified = true;
  host.refresh();
  return true;
}
