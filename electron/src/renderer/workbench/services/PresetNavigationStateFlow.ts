// Preset navigation's state flow: setlist browsing, the look-at settle and applying server state updates.

import {
  WORKBENCH_LOAD_SETTLE_MS,
  workbenchBackAsk,
  workbenchPreviewMark,
  workbenchSettledMark,
} from "../../../domain/workbench";
import type { SavedMark } from "../../../domain/workbench/presets/save-state";
import { lookingAtOf, setlistOfState } from "./PresetNavigationHelpers";
import type { PresetFlowContext } from "./PresetNavigationFlowTypes";
import { flowNow } from "./PresetNavigationFlowTypes";
import type { PresetRenameOutcome } from "./PresetNavigationTypes";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import { number3 } from "./PresetNavigationViewShared";

type State = NonNullable<ServerSnapshot["state"]>;

/** Implements the `namesLength` helper in the preset navigation state flow module. */
function namesLength(state: State): number {
  const setlists = state.setlists as { names?: unknown } | undefined;
  return setlists && Array.isArray(setlists.names) ? setlists.names.length : 0;
}

/** Implements the `presetLookAtSetlist` helper in the preset navigation state flow module. */
export function presetLookAtSetlist(ctx: PresetFlowContext, index: number): void {
  const state = ctx.deps.server.state;
  if (!state || !Number.isInteger(index) || index < 0 || index >= namesLength(state)) return;
  ctx.state.lookAt = index === setlistOfState(state) ? null : index;
  const looked = state.looking as { setlist?: number; state?: string } | null | undefined;
  const setlists = state.setlists as { shown?: number } | undefined;
  const there = !!looked && looked.setlist === index && looked.state !== "failed" && setlists?.shown === index;
  if (ctx.state.lookAt === null) presetSettleLook(ctx, true);
  else if (!there) ctx.deps.ask("setlist", { setlist: index });
  ctx.views.invalidateLists();
  ctx.deps.render();
  if (ctx.isPresetListOpen()) ctx.views.fillPresets();
}

/** Implements the `presetSettleLook` helper in the preset navigation state flow module. */
export function presetSettleLook(ctx: PresetFlowContext, now?: boolean): void {
  const state = ctx.deps.server.state;
  if (!state || !state.setlists) return;
  const setlists = state.setlists as { shown?: number };
  const decided = workbenchBackAsk({
    looking: lookingAtOf(ctx.state.lookAt, setlistOfState(state)),
    loaded: setlistOfState(state),
    shown: setlists.shown,
    now: flowNow(ctx.deps),
    askedAt: ctx.state.backAskedAt,
    tries: ctx.state.backTries,
    force: now === true,
  });
  ctx.state.backTries = decided.tries;
  if (decided.ask) {
    ctx.state.backAskedAt = flowNow(ctx.deps);
    ctx.deps.ask("setlist", { setlist: setlistOfState(state) });
  }
}

/** Implements the `presetLetLookGo` helper in the preset navigation state flow module. */
export function presetLetLookGo(ctx: PresetFlowContext): boolean {
  const view = ctx.deps.getView();
  if (ctx.state.lookAt === null || ctx.isPresetListOpen() || view.full === "presets" || view.drawer === "presets")
    return false;
  if (ctx.state.leaving || flowNow(ctx.deps) < ctx.state.holdLookUntil) return false;
  ctx.state.lookAt = null;
  ctx.views.invalidateLists();
  presetSettleLook(ctx, true);
  return true;
}

/** Implements the `presetTick` helper in the preset navigation state flow module. */
export function presetTick(ctx: PresetFlowContext): void {
  presetLetLookGo(ctx);
  if (ctx.state.lookAt === null) presetSettleLook(ctx, false);
}

/** Applies the rename outcome. */
function applyRenameOutcome(ctx: PresetFlowContext, state: State): void {
  const outcome = state.presetRename as PresetRenameOutcome | undefined;
  const asked = ctx.state.renameAsked;
  if (
    !asked ||
    !outcome ||
    outcome.setlist !== asked.setlist ||
    outcome.number !== asked.number ||
    outcome.name !== asked.name ||
    outcome.state === "asked"
  )
    return;
  if (outcome.state === "failed")
    ctx.deps.toast("HX Edit did not rename " + number3(asked.number) + " on the Floor. Its name is as it was.");
  if (ctx.state.pendingName && ctx.state.pendingName.key === asked.key) ctx.state.pendingName = null;
  ctx.state.renameAsked = null;
  ctx.views.invalidateLists();
}

/** Applies the setlist state. */
function applySetlistState(ctx: PresetFlowContext, state: State): void {
  const setlist = setlistOfState(state);
  const presets = state.presets;
  if (Array.isArray(presets) && presets.length && setlist !== null) {
    ctx.state.loadedNames = { setlist, names: presets };
    ctx.state.seenNames[setlist] = presets;
  }
  const looking = state.looking as { state?: string; names?: unknown[]; setlist?: number } | null | undefined;
  if (looking && looking.state === "ok" && Array.isArray(looking.names) && looking.setlist !== undefined)
    ctx.state.seenNames[looking.setlist] = looking.names;
  if (ctx.state.lookAt !== null && ctx.state.lookAt === setlist) ctx.state.lookAt = null;
  const clearNote = state.clearNote as { at?: number; text?: string } | undefined;
  if (clearNote && clearNote.at !== ctx.state.seenClearNote) {
    ctx.state.seenClearNote = clearNote.at as number;
    ctx.deps.stickyNote(String(clearNote.text || ""));
  }
}

/** Applies the saved mark. */
function applySavedMark(ctx: PresetFlowContext, before: string, after: string, state: State): void {
  const mark = ctx.state.savedMark;
  const settled =
    before !== after || mark.key !== after || (typeof mark.at !== "number" && typeof state.undoAt === "number");
  ctx.state.savedMark = settled
    ? {
        key: after,
        at: (state.undoAt as number | undefined) ?? null,
        settle: flowNow(ctx.deps) + WORKBENCH_LOAD_SETTLE_MS,
      }
    : (workbenchSettledMark(mark, after, state.undoAt, flowNow(ctx.deps), ctx.deps.getEditAskedAt()) as SavedMark);
  ctx.state.savedMark = workbenchPreviewMark(
    ctx.state.savedMark,
    after,
    state.undoAt,
    state.previewEnded as { from?: number; to?: number; at?: number } | null,
    flowNow(ctx.deps),
  ) as SavedMark;
}

/** Returns the preset handle state. */
export function presetHandleState(ctx: PresetFlowContext, before: string, after: string): void {
  const state = ctx.deps.server.state;
  if (!state) return;
  if (before !== after) {
    ctx.state.snapGroup = null;
    ctx.state.pendingName = null;
  }
  applyRenameOutcome(ctx, state);
  applySetlistState(ctx, state);
  applySavedMark(ctx, before, after, state);
}
