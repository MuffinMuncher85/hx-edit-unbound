// Preset navigation's leave and Save flows: the save confirmation, preview-ending hold and leave answer.

import { WORKBENCH_PREVIEW_END_WAIT_MS, workbenchPreviewOn, workbenchSaveHold } from "../../../domain/workbench";
import { pendingHereOf, presetWordOf } from "./PresetNavigationHelpers";
import type { PresetFlowContext } from "./PresetNavigationFlowTypes";
import { flowNow } from "./PresetNavigationFlowTypes";
import { SAVE_WAIT_MS } from "./PresetNavigationTypes";
import { metronomeDirtyState } from "./MetronomeDirtyState";

/** Implements the `presetLeaveAnswer` helper in the preset navigation leave save flow module. */
export function presetLeaveAnswer(ctx: PresetFlowContext, answer: string | null | undefined): void {
  if (!ctx.state.leaveRequest) return;
  ctx.state.leaveRequest.accept(answer === "stay" ? null : (answer ?? null));
}

/** Implements the `presetConfirmSave` helper in the preset navigation leave save flow module. */
export function presetConfirmSave(ctx: PresetFlowContext): void {
  const state = ctx.deps.server.state;
  if (ctx.state.saveConfirming || ctx.state.saveHeld || !state || !state.preset) return;
  const key = presetWordOf(state);
  const preset = state.preset;
  ctx.state.saveConfirming = true;
  void Promise.resolve(
    ctx.deps.confirm(
      "Save “" +
        String(preset.name || "this preset") +
        "” to the Floor? This writes the preset to the Floor’s stored copy (flash): your edits become the preset’s saved version. Undo in the Workbench does not take a save back.",
      "Save to Floor",
    ),
  ).then((ok) => {
    ctx.state.saveConfirming = false;
    if (ok && ctx.deps.server.state && presetWordOf(ctx.deps.server.state) === key) presetSave(ctx);
  });
}

/** Implements the `presetSave` helper in the preset navigation leave save flow module. */
export function presetSave(ctx: PresetFlowContext, then?: (() => void) | null): void {
  const callback = typeof then === "function" ? then : null;
  const state = ctx.deps.server.state;
  if (ctx.state.saveHeld || !state || !state.preset) return;
  const on = presetPreviewOn(ctx);
  if (!on) {
    presetSaveNow(ctx);
    if (callback) callback();
    return;
  }
  if (on === "session") {
    ctx.deps.stickyNote(
      "Not saved. A preview is playing from slot 128 on the Floor; saving now would keep the preview in the preset. End the preview (NAM library or the TONE3000 tray), then Save.",
    );
    return;
  }
  ctx.state.saveHeld = {
    since: flowNow(ctx.deps),
    until: flowNow(ctx.deps) + WORKBENCH_PREVIEW_END_WAIT_MS,
    offAt: 0,
    then: callback,
    key: presetWordOf(state),
    on,
  };
  if (on === "library") ctx.deps.ask("levels", { do: "end" });
  else ctx.deps.ask("tray", { do: "end", trial: ctx.deps.server.toneTray?.trial });
  ctx.deps.toast("Ending the preview first (the block gets its own capture back), then saving…");
}

/** Implements the `presetHoldSave` helper in the preset navigation leave save flow module. */
export function presetHoldSave(ctx: PresetFlowContext): void {
  if (!ctx.state.saveHeld) return;
  const held = ctx.state.saveHeld;
  const state = ctx.deps.server.state;
  if (!state || presetWordOf(state) !== held.key) {
    ctx.state.saveHeld = null;
    ctx.deps.stickyNote("Not saved. Another preset was loaded while the preview was ending.");
    return;
  }
  const step = workbenchSaveHold(
    held,
    flowNow(ctx.deps),
    presetPreviewOn(ctx),
    state?.undoAt,
    state?.previewEnded as { from?: number; to?: number; at?: number } | null,
  );
  held.offAt = step.offAt;
  if (step.next === "wait") return;
  ctx.state.saveHeld = null;
  if (step.next === "give-up") {
    contextGiveUpNote(ctx, held);
    return;
  }
  presetSaveNow(ctx);
  if (held.then) held.then();
}

/** Implements the `contextGiveUpNote` helper in the preset navigation leave save flow module. */
function contextGiveUpNote(ctx: PresetFlowContext, held: NonNullable<PresetFlowContext["state"]["saveHeld"]>): void {
  const why = String(
    (held.on === "library"
      ? ctx.deps.levelsService.floor && ctx.deps.levelsService.floor["text"]
      : ctx.deps.server.toneTray && ctx.deps.server.toneTray["text"]) || "",
  ).trim();
  ctx.deps.stickyNote(
    "Not saved. The preview could not be ended, so the preset would have kept the preview in slot 128." +
      (why ? " " + why : ""),
  );
  ctx.views.drawBar();
}

/** Implements the `presetPreviewOn` helper in the preset navigation leave save flow module. */
function presetPreviewOn(ctx: PresetFlowContext): string {
  return workbenchPreviewOn(
    ctx.deps.server.state as unknown as { previewing?: boolean } | null,
    ctx.deps.levelsService.floor,
    ctx.deps.server.toneTray as Record<string, unknown> | null,
  );
}

/** Implements the `presetSaveNow` helper in the preset navigation leave save flow module. */
function presetSaveNow(ctx: PresetFlowContext): void {
  const state = ctx.deps.server.state;
  if (state && state.preset && typeof state.undoAt === "number")
    ctx.state.savedMark = { key: presetWordOf(state), at: state.undoAt };
  if (state) metronomeDirtyState.confirmSave(presetWordOf(state));
  ctx.deps.ask("save", { confirm: true });
  const pending = pendingHereOf(ctx.state.pendingName, presetWordOf(state));
  if (pending && state?.preset) {
    const ask = { key: pending.key, setlist: state.preset.setlist, number: state.preset.number, name: pending.name };
    ctx.state.renameAsked = ask;
    setTimeout(() => {
      const current = ctx.deps.server.state;
      if (current && presetWordOf(current) === ask.key && ctx.state.renameAsked === ask) {
        ctx.deps.ask("rename", { what: "preset", setlist: ask.setlist, number: ask.number, name: ask.name });
      } else if (ctx.state.renameAsked === ask) ctx.state.renameAsked = null;
    }, SAVE_WAIT_MS);
  }
  ctx.views.drawBar();
}
