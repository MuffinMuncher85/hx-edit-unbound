// Shared constants, caches and small helpers for the live controller/footswitch assignment port.

import { isRecord } from "../catalog/catalogRecord";
import { GRID_SIZE } from "../helix/helixAssign";
import type { ServerMessage } from "../../../shared/protocol/messages";
import type { SessionBlock, SessionModelParam } from "../session/types";
import { usbMap } from "../usb/types";
import type { LiveHost } from "./liveTypes";
import { gridIndexOf } from "./liveBlobRead";

export const ASSIGN_OP = 37;
export const ASSIGN_MIN_OP = 65;
export const ASSIGN_MAX_OP = 66;
export const ASSIGN_CC_OP = 64;
export const FOOTSWITCH_OP = 33;
export const SWITCH_TYPE_OP = 58;
export const SWITCH_LABEL_OP = 59;
export const SWITCH_LABEL_CLEAR_OP = 60;
export const SWITCH_COLOUR_OP = 61;
export const SWITCH_COLOUR_AUTO_OP = 62;

export const K_SWITCH = 102;
export const K_MOMENTARY = 65;
export const K_NAME = 109;
export const K_LED = 66;

export const TABLE_FAILURE = "The unit’s assignment table cannot hold that change.";

export interface SwitchConfig {
  label: string;
  momentary: boolean;
  color: number;
}

export interface AssignmentContext {
  readonly host: LiveHost;
  readonly switches: Map<string, SwitchConfig>;
}

const decoder = new TextDecoder();

/** Implements the `assignmentBlock` helper in the live assignment shared module. */
export function assignmentBlock(host: LiveHost): SessionBlock | null {
  const block = host.findBlock(host.state.selected, false);
  if (!block || !String(block.id).startsWith("block")) return null;
  return block;
}

/** Implements the `selectedExactly` helper in the live assignment shared module. */
export function selectedExactly(host: LiveHost, block: SessionBlock): boolean {
  const selected = host.state.selected;
  if (!isRecord(selected)) return false;
  const keys = Object.keys(selected);
  return keys.length === 2 && selected.dsp === block.dsp && selected.id === block.id;
}

/** Implements the `assignmentParams` helper in the live assignment shared module. */
export function assignmentParams(host: LiveHost, block: SessionBlock): SessionModelParam[] {
  const params = host.catalog.models?.[block.model]?.params;
  if (!Array.isArray(params)) return [];
  return params.filter((param) => isRecord(param) && Boolean(param.id));
}

/** Implements the `flatOf` helper in the live assignment shared module. */
export function flatOf(block: SessionBlock): number | null {
  const grid = gridIndexOf(block);
  return grid === null ? null : block.dsp * GRID_SIZE + grid;
}

/** Implements the `pushAssignment` helper in the live assignment shared module. */
export function pushAssignment(ctx: AssignmentContext, previous: Uint8Array): ServerMessage[] {
  ctx.host.commitBlob(previous);
  ctx.host.refresh();
  ctx.switches.clear();
  return ctx.host.messages();
}

/** Implements the `emptySwitch` helper in the live assignment shared module. */
function emptySwitch(): SwitchConfig {
  return { label: "", momentary: false, color: 0 };
}

/** Implements the `replyGet` helper in the live assignment shared module. */
function replyGet(reply: unknown, key: number): unknown {
  if (reply instanceof Map) return reply.get(key);
  if (isRecord(reply)) return reply[String(key)];
  return undefined;
}

/** Returns the reply text. */
function replyText(value: unknown): string {
  if (value instanceof Uint8Array) {
    const cut = value.indexOf(0);
    return decoder.decode(cut >= 0 ? value.subarray(0, cut) : value);
  }
  return typeof value === "string" ? value : "";
}

/** Implements the `switchReply` helper in the live assignment shared module. */
function switchReply(reply: unknown): SwitchConfig {
  if (!(reply instanceof Map) && !isRecord(reply)) return emptySwitch();
  const led = replyGet(reply, K_LED);
  return {
    label: replyText(replyGet(reply, K_NAME)),
    momentary: Boolean(replyGet(reply, K_MOMENTARY)),
    color: typeof led === "number" && Number.isInteger(led) ? led : 0,
  };
}

/** Reads the switch reply. */
function readSwitchReply(host: LiveHost, number: number): SwitchConfig {
  try {
    const channel = host.editor.editor;
    if (!channel) return emptySwitch();
    return switchReply(channel.request(FOOTSWITCH_OP, usbMap([[K_SWITCH, number]])));
  } catch {
    return emptySwitch();
  }
}

/** Reads the switch. */
export function readSwitch(ctx: AssignmentContext, number: number): SwitchConfig {
  const preset = ctx.host.currentPreset;
  const key = `${preset.setlist}:${preset.preset}:${number}`;
  const cached = ctx.switches.get(key);
  if (cached) return cached;
  const found = readSwitchReply(ctx.host, number);
  ctx.switches.set(key, found);
  return found;
}
