// Preset and snapshot renaming: beginning the inline editor, keeping the typed name and its wait window.

import {
  WORKBENCH_NAME_LIMITS,
  workbenchNameDone,
  workbenchNameTyped,
  workbenchPendingNamed,
} from "../../../domain/workbench";
import { presetShownNameOf, presetWordOf, pendingHereOf } from "./PresetNavigationHelpers";
import type { PresetNavigationDeps } from "./PresetNavigationTypes";
import { PRESET_RENAME_UNAVAILABLE, RENAME_WAIT_MS } from "./PresetNavigationTypes";
import type { PresetNavigationState } from "./PresetNavigationState";
import type { PresetNavigationViewService } from "./PresetNavigationViewService";

export interface PresetRenameContext {
  state: PresetNavigationState;
  deps: PresetNavigationDeps;
  views: PresetNavigationViewService;
  closePresets: () => void;
  drawBar: () => void;
  now: () => number;
}

/** Implements the `beginSnapshotRename` helper in the preset navigation renames module. */
export function beginSnapshotRename(ctx: PresetRenameContext, index: number): void {
  const state = ctx.deps.server.state;
  if (!ctx.deps.server.visible || !state || !state.preset || ctx.state.snapRename || ctx.state.leaving) return;
  const limit = WORKBENCH_NAME_LIMITS.snapshot;
  const before = (state.snapshots || [])[index];
  if (!limit || typeof before !== "string") return;
  ctx.closePresets();
  ctx.deps.closeMenu();
  ctx.state.snapRename = { index, before, limit, preset: presetWordOf(state) };
  ctx.deps.dispatch({ type: "snapshot-rename", rename: { index, value: workbenchNameTyped(before, limit), limit } });
}

/** Implements the `finishSnapshotRename` helper in the preset navigation renames module. */
export function finishSnapshotRename(ctx: PresetRenameContext, value: string, keep: boolean): void {
  const pending = ctx.state.snapRename;
  if (!pending) return;
  ctx.state.snapRename = null;
  ctx.deps.dispatch({ type: "snapshot-rename", rename: null });
  if (keep) {
    const name = workbenchNameDone(value, pending.before, pending.limit);
    if (name) {
      ctx.state.renamed = {
        index: pending.index as number,
        name,
        preset: presetWordOf(ctx.deps.server.state),
        until: ctx.now() + RENAME_WAIT_MS,
      };
      ctx.deps.ask("rename", { what: "snapshot", index: pending.index, name });
      setTimeout(() => {
        if (ctx.deps.server.state) ctx.drawBar();
      }, RENAME_WAIT_MS + 100);
      ctx.views.invalidateLists();
      ctx.deps.render();
    }
  }
  if (ctx.deps.server.state) ctx.drawBar();
}

/** Implements the `beginPresetRename` helper in the preset navigation renames module. */
export function beginPresetRename(ctx: PresetRenameContext): void {
  const state = ctx.deps.server.state;
  if (!ctx.deps.server.visible || !state || !state.preset || ctx.state.presetRename || ctx.state.leaving) return;
  const limit = WORKBENCH_NAME_LIMITS.preset;
  const before = presetShownNameOf(state, pendingHereOf(ctx.state.pendingName, presetWordOf(state)));
  if (!limit || typeof before !== "string") return;
  ctx.closePresets();
  ctx.deps.closeMenu();
  const word = presetWordOf(state);
  ctx.state.presetRename = { before, limit, preset: word };
  ctx.deps.dispatch({
    type: "preset-rename",
    rename: { preset: word, value: workbenchNameTyped(before, limit), limit },
  });
}

/** Implements the `keepPresetRename` helper in the preset navigation renames module. */
function keepPresetRename(
  ctx: PresetRenameContext,
  value: string,
  pending: NonNullable<PresetRenameContext["state"]["presetRename"]>,
): void {
  const name = workbenchNameDone(value, pending.before, pending.limit);
  if (!name) return;
  const state = ctx.deps.server.state;
  if (state?.presetRenameReady !== true) ctx.deps.toast(PRESET_RENAME_UNAVAILABLE);
  else if (state?.preset) ctx.state.pendingName = workbenchPendingNamed(presetWordOf(state), name, state.preset.name);
  ctx.views.invalidateLists();
  ctx.deps.render();
}

/** Implements the `finishPresetRename` helper in the preset navigation renames module. */
export function finishPresetRename(ctx: PresetRenameContext, value: string, keep: boolean): void {
  const pending = ctx.state.presetRename;
  if (!pending) return;
  ctx.state.presetRename = null;
  ctx.deps.dispatch({ type: "preset-rename", rename: null });
  if (keep) keepPresetRename(ctx, value, pending);
  if (ctx.deps.server.state) ctx.drawBar();
}

/** Implements the `snapshotShown` helper in the preset navigation renames module. */
export function snapshotShown(ctx: PresetRenameContext, index: number, name: string): string {
  if (!ctx.state.renamed) return name;
  const state = ctx.deps.server.state;
  if (
    ctx.state.renamed.preset !== presetWordOf(state) ||
    ((state?.snapshots || [])[ctx.state.renamed.index] as unknown as string) === ctx.state.renamed.name
  ) {
    ctx.state.renamed = null;
    return name;
  }
  if (ctx.now() > ctx.state.renamed.until) {
    ctx.deps.toast("HX Edit did not rename snapshot " + (ctx.state.renamed.index + 1) + ". Its name is as it was.");
    ctx.state.renamed = null;
    return name;
  }
  return ctx.state.renamed.index === index ? ctx.state.renamed.name : name;
}
