// Preset navigation's load flow: the unsaved-changes dialog, save-then-load and the Esc/Enter keys.

import { WORKBENCH_PREVIEW_END_WAIT_MS } from "../../../domain/workbench";
import {
  changedHereOf,
  loadedPresetsOf,
  namesInOf,
  presetWordOf,
  setlistNameOf,
  setlistOfState,
} from "./PresetNavigationHelpers";
import type { PresetFlowContext } from "./PresetNavigationFlowTypes";
import { flowNow } from "./PresetNavigationFlowTypes";
import { HOLD_LOOK_MS, SAVE_WAIT_MS } from "./PresetNavigationTypes";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import type { LeaveModel } from "../models";
import { number3 } from "./PresetNavigationViewShared";
import { presetSettleLook } from "./PresetNavigationStateFlow";
import { presetSave } from "./PresetNavigationLeaveSaveFlow";

type LoadTarget = number | "previous" | "next" | { setlist: number; number: number };

interface LoadInfo {
  state: NonNullable<ServerSnapshot["state"]>;
  target: LoadTarget;
  there: string;
  other: boolean;
}

/** Loads the target number. */
function loadTargetNumber(target: LoadTarget, other: boolean): number | string {
  return other ? (target as { number: number }).number : (target as number | string);
}

/** Loads the names. */
function loadNames(
  state: NonNullable<ServerSnapshot["state"]>,
  ctx: PresetFlowContext,
  target: LoadTarget,
  other: boolean,
): unknown[] {
  return (
    (other
      ? namesInOf(state, ctx.state.loadedNames, (target as { setlist: number }).setlist, setlistOfState(state)).names
      : loadedPresetsOf(state, ctx.state.loadedNames, setlistOfState(state))) || []
  );
}

/** Loads the there. */
function loadThere(
  state: NonNullable<ServerSnapshot["state"]>,
  target: LoadTarget,
  number: number | string,
  names: unknown[],
  other: boolean,
): string {
  return Number.isInteger(number)
    ? number3(number as number) +
        " " +
        String(names[number as number] || "") +
        (other ? " in " + setlistNameOf(state, (target as { setlist: number }).setlist) : "")
    : "the " + String(target) + " preset";
}

/** Saves the then load. */
function saveThenLoad(ctx: PresetFlowContext, info: LoadInfo): void {
  const from = presetWordOf(info.state);
  if (info.other)
    ctx.state.holdLookUntil = flowNow(ctx.deps) + WORKBENCH_PREVIEW_END_WAIT_MS + SAVE_WAIT_MS + HOLD_LOOK_MS;
  presetSave(ctx, () => {
    if (info.other) ctx.state.holdLookUntil = flowNow(ctx.deps) + SAVE_WAIT_MS + HOLD_LOOK_MS;
    ctx.deps.toast("Saving, then loading " + info.there + "…");
    setTimeout(() => {
      if (ctx.deps.server.state && presetWordOf(ctx.deps.server.state) === from) ctx.deps.ask("preset", info.target);
    }, SAVE_WAIT_MS);
  });
}

/** Implements the `leaveAnswerHandler` helper in the preset navigation load flow module. */
function leaveAnswerHandler(ctx: PresetFlowContext, info: LoadInfo, stop: () => void): (answer: string | null) => void {
  return (answer: string | null): void => {
    stop();
    ctx.state.leaveRequest = null;
    ctx.deps.setLeave(null);
    ctx.state.leaving = false;
    if (answer === "drop") ctx.deps.ask("preset", info.target);
    if (answer === "save") saveThenLoad(ctx, info);
  };
}

/** Implements the `leaveKeys` helper in the preset navigation load flow module. */
function leaveKeys(done: (answer: string | null) => void): (event: { key: string; stopPropagation(): void }) => void {
  return (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      done(null);
    } else if (event.key === "Enter") {
      event.stopPropagation();
      done("save");
    }
  };
}

/** Implements the `leaveDialog` helper in the preset navigation load flow module. */
function leaveDialog(
  id: number,
  now: { number?: number; name?: string } | null | undefined,
  there: string,
  saveLabel: string,
): Record<string, unknown> {
  return {
    id,
    title: number3(now?.number ?? 0) + " " + String(now?.name || "") + " has unsaved changes",
    message:
      "You are loading " + there + ". What you changed in this preset is lost unless you save it to the Floor first.",
    saveLabel,
    dropTitle: "Load " + there + " and lose what was changed here",
    saveTitle: "HX Edit's Save Preset, then " + there,
  };
}

/** Implements the `presetLoad` helper in the preset navigation load flow module. */
export function presetLoad(ctx: PresetFlowContext, target: LoadTarget): void {
  const state = ctx.deps.server.state;
  if (ctx.state.leaving || !state) return;
  if (!(target && typeof target === "object")) presetSettleLook(ctx, true);
  else ctx.state.holdLookUntil = flowNow(ctx.deps) + HOLD_LOOK_MS;
  const word = presetWordOf(state);
  if (!changedHereOf(state, word, ctx.state.savedMark, ctx.state.pendingName)) {
    ctx.deps.ask("preset", target);
    return;
  }
  const other = !!target && typeof target === "object";
  const number = loadTargetNumber(target, other);
  const names = loadNames(state, ctx, target, other);
  const there = loadThere(state, target, number, names, other);
  /** Implements the `stop` operation. */
  let stop = (): void => {};
  const done = leaveAnswerHandler(ctx, { state, target, there, other }, () => stop());
  const saveLabel = "Save, then load " + (Number.isInteger(number) ? number3(number as number) : "it");
  stop = ctx.deps.listenKeys(leaveKeys(done));
  ctx.state.leaving = true;
  const request = { id: ++ctx.state.leaveSeq, accept: done };
  ctx.state.leaveRequest = request;
  ctx.deps.setLeave(leaveDialog(request.id, state.preset, there, saveLabel) as unknown as LeaveModel);
}
