// Footswitch label, colour and momentary writes through the unit's editor channel.

import type { ServerMessage } from "../../../shared/protocol/messages";
import { isRecord } from "../catalog/catalogRecord";
import { usbMap, type UsbValue } from "../usb/types";
import {
  K_LED,
  K_MOMENTARY,
  K_NAME,
  K_SWITCH,
  SWITCH_COLOUR_AUTO_OP,
  SWITCH_COLOUR_OP,
  SWITCH_LABEL_CLEAR_OP,
  SWITCH_LABEL_OP,
  SWITCH_TYPE_OP,
  type AssignmentContext,
} from "./liveAssignmentShared";
import type { LiveHost } from "./liveTypes";

/** Implements the `switchField` helper in the live assignment switch module. */
export function switchField(ctx: AssignmentContext, value: Record<string, unknown>): ServerMessage[] {
  if (value.field === "fsMomentary") return momentaryField(ctx, value);
  if (value.field === "fsLabel") return labelField(ctx, value);
  return colourField(ctx, value);
}

/** Implements the `footswitchNumber` helper in the live assignment switch module. */
function footswitchNumber(host: LiveHost): number | null {
  const footswitch = host.state.assign?.footswitch;
  if (!isRecord(footswitch)) return null;
  const index = footswitch.index;
  return typeof index === "number" && Number.isInteger(index) ? index : null;
}

/** Implements the `selectedRecord` helper in the live assignment switch module. */
function selectedRecord(host: LiveHost): Record<string, unknown> | null {
  return isRecord(host.state.selected) ? { ...host.state.selected } : null;
}

/** Implements the `momentaryField` helper in the live assignment switch module. */
function momentaryField(ctx: AssignmentContext, value: Record<string, unknown>): ServerMessage[] {
  const number = footswitchNumber(ctx.host);
  if (number === null || typeof value.value !== "boolean") {
    return ctx.host.notice("Choose a footswitch first.");
  }
  return switchOp(
    ctx,
    SWITCH_TYPE_OP,
    usbMap([
      [K_SWITCH, number - 1],
      [K_MOMENTARY, value.value],
    ]),
    selectedRecord(ctx.host),
  );
}

/** Implements the `labelField` helper in the live assignment switch module. */
function labelField(ctx: AssignmentContext, value: Record<string, unknown>): ServerMessage[] {
  const number = footswitchNumber(ctx.host);
  if (number === null) return ctx.host.notice("Choose a footswitch first.");
  const text = value.value === null || value.value === undefined ? "" : String(value.value);
  if (!labelFits(text)) return ctx.host.notice("The footswitch label must be at most 16 ASCII characters.");
  if (text) {
    return switchOp(
      ctx,
      SWITCH_LABEL_OP,
      usbMap([
        [K_SWITCH, number - 1],
        [K_NAME, text],
      ]),
      selectedRecord(ctx.host),
    );
  }
  return switchOp(ctx, SWITCH_LABEL_CLEAR_OP, usbMap([[K_SWITCH, number - 1]]), selectedRecord(ctx.host));
}

/** Implements the `labelFits` helper in the live assignment switch module. */
function labelFits(text: string): boolean {
  if (text.length > 16) return false;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 32 || code > 126) return false;
  }
  return true;
}

/** Implements the `colourField` helper in the live assignment switch module. */
function colourField(ctx: AssignmentContext, value: Record<string, unknown>): ServerMessage[] {
  const number = footswitchNumber(ctx.host);
  if (number === null) return ctx.host.notice("Choose a footswitch first.");
  const colours = ctx.host.catalog.ledColors ?? [];
  const next = value.value;
  if (typeof next !== "number" || !Number.isInteger(next) || next < 0 || next >= Math.max(1, colours.length)) {
    return ctx.host.notice("Invalid LED colour.");
  }
  if (next === 0) {
    return switchOp(ctx, SWITCH_COLOUR_AUTO_OP, usbMap([[K_SWITCH, number - 1]]), selectedRecord(ctx.host));
  }
  return switchOp(
    ctx,
    SWITCH_COLOUR_OP,
    usbMap([
      [K_SWITCH, number - 1],
      [K_LED, next],
    ]),
    selectedRecord(ctx.host),
  );
}

/** Implements the `switchOp` helper in the live assignment switch module. */
function switchOp(
  ctx: AssignmentContext,
  opcode: number,
  args: UsbValue,
  selected: Record<string, unknown> | null,
): ServerMessage[] {
  const host = ctx.host;
  try {
    const channel = host.editor.editor;
    if (!channel) return host.notice("This unit has no footswitch settings available.");
    channel.request(opcode, args);
  } catch (error) {
    return host.notice(error instanceof Error ? error.message : String(error));
  }
  return rereadAfterSwitch(ctx, selected);
}

/** Implements the `rereadAfterSwitch` helper in the live assignment switch module. */
function rereadAfterSwitch(ctx: AssignmentContext, selected: Record<string, unknown> | null): ServerMessage[] {
  const host = ctx.host;
  try {
    const blob = host.editor.editBuffer();
    host.adopt(blob);
    if (selected) {
      host.state.selected = selected as unknown as { dsp: number; id: string };
      host.syncSelected();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    host.trace?.(`floor live: could not read the edit buffer after an assignment write (${message})`);
  }
  ctx.switches.clear();
  return host.messages();
}
