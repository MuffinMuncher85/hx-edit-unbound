// Preset navigation's state flow: Save/leave, setlist browsing, and applying server state updates.

import {
  WORKBENCH_LOAD_SETTLE_MS,
  WORKBENCH_PREVIEW_END_WAIT_MS,
  workbenchBackAsk,
  workbenchPreviewMark,
  workbenchPreviewOn,
  workbenchSaveHold,
  workbenchSettledMark,
} from "../../../domain/workbench";
import type { SavedMark } from "../../../domain/workbench/presets/save-state";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import type { PresetNavigationDeps } from "./PresetNavigationTypes";
import type { PresetRenameOutcome } from "./PresetNavigationTypes";
import { HOLD_LOOK_MS, SAVE_WAIT_MS } from "./PresetNavigationTypes";
import type { PresetNavigationState } from "./PresetNavigationState";
import type { PresetNavigationViewService } from "./PresetNavigationViewService";
import { number3 } from "./PresetNavigationViews";
import {
  changedHereOf,
  loadedPresetsOf,
  lookingAtOf,
  namesInOf,
  pendingHereOf,
  presetWordOf,
  setlistNameOf,
  setlistOfState,
} from "./PresetNavigationHelpers";

type State = NonNullable<ServerSnapshot["state"]>;

export class PresetNavigationFlow {
  constructor(
    private readonly state: PresetNavigationState,
    private readonly deps: PresetNavigationDeps,
    private readonly views: PresetNavigationViewService,
    private readonly isPresetListOpen: () => boolean,
  ) {}

  leaveAnswer(answer: string | null | undefined): void {
    if (!this.state.leaveRequest) return;
    this.state.leaveRequest.accept(answer === "stay" ? null : (answer ?? null));
  }

  confirmSavePreset(): void {
    const state = this.deps.server.state;
    if (this.state.saveConfirming || this.state.saveHeld || !state || !state.preset) return;
    const key = presetWordOf(state);
    const preset = state.preset;
    this.state.saveConfirming = true;
    void Promise.resolve(
      this.deps.confirm(
        "Save “" +
          String(preset.name || "this preset") +
          "” to the Floor? This writes the preset to the Floor’s stored copy (flash): your edits become the preset’s saved version. Undo in the Workbench does not take a save back.",
        "Save to Floor",
      ),
    ).then((ok) => {
      this.state.saveConfirming = false;
      if (ok && this.deps.server.state && presetWordOf(this.deps.server.state) === key) this.savePreset();
    });
  }

  savePreset(then?: (() => void) | null): void {
    const callback = typeof then === "function" ? then : null;
    const state = this.deps.server.state;
    if (this.state.saveHeld || !state || !state.preset) return;
    const on = this.previewOn();
    if (!on) {
      this.saveNow();
      if (callback) callback();
      return;
    }
    if (on === "session") {
      this.deps.stickyNote(
        "Not saved. A preview is playing from slot 128 on the Floor; saving now would keep the preview in the preset. End the preview (NAM library or the TONE3000 tray), then Save.",
      );
      return;
    }
    this.state.saveHeld = {
      since: this.now(),
      until: this.now() + WORKBENCH_PREVIEW_END_WAIT_MS,
      offAt: 0,
      then: callback,
      key: presetWordOf(state),
      on,
    };
    if (on === "library") this.deps.ask("levels", { do: "end" });
    else this.deps.ask("tray", { do: "end", trial: this.deps.server.toneTray?.trial });
    this.deps.toast("Ending the preview first (the block gets its own capture back), then saving…");
  }

  holdSave(): void {
    if (!this.state.saveHeld) return;
    const held = this.state.saveHeld;
    const state = this.deps.server.state;
    if (!state || presetWordOf(state) !== held.key) {
      this.state.saveHeld = null;
      this.deps.stickyNote("Not saved. Another preset was loaded while the preview was ending.");
      return;
    }
    const step = workbenchSaveHold(
      held,
      this.now(),
      this.previewOn(),
      state?.undoAt,
      state?.previewEnded as { from?: number; to?: number; at?: number } | null,
    );
    held.offAt = step.offAt;
    if (step.next === "wait") return;
    this.state.saveHeld = null;
    if (step.next === "give-up") {
      const why = String(
        (held.on === "library"
          ? this.deps.levelsService.floor && this.deps.levelsService.floor["text"]
          : this.deps.server.toneTray && this.deps.server.toneTray["text"]) || "",
      ).trim();
      this.deps.stickyNote(
        "Not saved. The preview could not be ended, so the preset would have kept the preview in slot 128." +
          (why ? " " + why : ""),
      );
      this.views.drawBar();
      return;
    }
    this.saveNow();
    if (held.then) held.then();
  }

  loadPreset(target: number | "previous" | "next" | { setlist: number; number: number }): void {
    const state = this.deps.server.state;
    if (this.state.leaving || !state) return;
    if (!(target && typeof target === "object")) this.settleLook(true);
    else this.state.holdLookUntil = this.now() + HOLD_LOOK_MS;
    const word = presetWordOf(state);
    if (!changedHereOf(state, word, this.state.savedMark, this.state.pendingName)) {
      this.deps.ask("preset", target);
      return;
    }
    const other = !!target && typeof target === "object";
    const number = other ? (target as { number: number }).number : (target as number | string);
    const names =
      (other
        ? namesInOf(state, this.state.loadedNames, (target as { setlist: number }).setlist, setlistOfState(state)).names
        : loadedPresetsOf(state, this.state.loadedNames, setlistOfState(state))) || [];
    const three = (n: number): string => String(n).padStart(3, "0");
    const now = state.preset;
    const there = Number.isInteger(number)
      ? three(number as number) +
        " " +
        String(names[number as number] || "") +
        (other ? " in " + setlistNameOf(state, (target as { setlist: number }).setlist) : "")
      : "the " + String(target) + " preset";
    let stop = (): void => {};
    const done = (answer: string | null): void => {
      stop();
      this.state.leaveRequest = null;
      this.deps.dispatch({ type: "ui", patch: { leave: null } });
      this.state.leaving = false;
      if (answer === "drop") this.deps.ask("preset", target);
      if (answer === "save") {
        const from = presetWordOf(state);
        if (other) this.state.holdLookUntil = this.now() + WORKBENCH_PREVIEW_END_WAIT_MS + SAVE_WAIT_MS + HOLD_LOOK_MS;
        this.savePreset(() => {
          if (other) this.state.holdLookUntil = this.now() + SAVE_WAIT_MS + HOLD_LOOK_MS;
          this.deps.toast("Saving, then loading " + there + "…");
          setTimeout(() => {
            if (this.deps.server.state && presetWordOf(this.deps.server.state) === from)
              this.deps.ask("preset", target);
          }, SAVE_WAIT_MS);
        });
      }
    };
    const saveLabel = "Save, then load " + (Number.isInteger(number) ? three(number as number) : "it");
    const keys = (event: { key: string; stopPropagation(): void }): void => {
      if (event.key === "Escape") {
        event.stopPropagation();
        done(null);
      } else if (event.key === "Enter") {
        event.stopPropagation();
        done("save");
      }
    };
    stop = this.deps.listenKeys(keys);
    this.state.leaving = true;
    this.state.leaveRequest = { id: ++this.state.leaveSeq, accept: done };
    this.deps.dispatch({
      type: "ui",
      patch: {
        leave: {
          id: this.state.leaveRequest.id,
          title: three(now?.number ?? 0) + " " + String(now?.name || "") + " has unsaved changes",
          message:
            "You are loading " +
            there +
            ". What you changed in this preset is lost unless you save it to the Floor first.",
          saveLabel,
          dropTitle: "Load " + there + " and lose what was changed here",
          saveTitle: "HX Edit's Save Preset, then " + there,
        },
      },
    });
  }

  lookAtSetlist(index: number): void {
    const state = this.deps.server.state;
    if (!state || !Number.isInteger(index) || index < 0 || index >= namesLength(state)) return;
    this.state.lookAt = index === setlistOfState(state) ? null : index;
    const looked = state.looking as { setlist?: number; state?: string } | null | undefined;
    const setlists = state.setlists as { shown?: number } | undefined;
    const there = !!looked && looked.setlist === index && looked.state !== "failed" && setlists?.shown === index;
    if (this.state.lookAt === null) this.settleLook(true);
    else if (!there) this.deps.ask("setlist", { setlist: index });
    this.views.invalidateLists();
    this.deps.render();
    if (this.isPresetListOpen()) this.views.fillPresets();
  }

  settleLook(now?: boolean): void {
    const state = this.deps.server.state;
    if (!state || !state.setlists) return;
    const setlists = state.setlists as { shown?: number };
    const decided = workbenchBackAsk({
      looking: lookingAtOf(this.state.lookAt, setlistOfState(state)),
      loaded: setlistOfState(state),
      shown: setlists.shown,
      now: this.now(),
      askedAt: this.state.backAskedAt,
      tries: this.state.backTries,
      force: now === true,
    });
    this.state.backTries = decided.tries;
    if (decided.ask) {
      this.state.backAskedAt = this.now();
      this.deps.ask("setlist", { setlist: setlistOfState(state) });
    }
  }

  letLookGo(): boolean {
    const view = this.deps.getView();
    if (this.state.lookAt === null || this.isPresetListOpen() || view.full === "presets" || view.drawer === "presets")
      return false;
    if (this.state.leaving || this.now() < this.state.holdLookUntil) return false;
    this.state.lookAt = null;
    this.views.invalidateLists();
    this.settleLook(true);
    return true;
  }

  tick(): void {
    this.letLookGo();
    if (this.state.lookAt === null) this.settleLook(false);
  }

  handleState(before: string, after: string): void {
    const state = this.deps.server.state;
    if (!state) return;
    if (before !== after) {
      this.state.snapGroup = null;
      this.state.pendingName = null;
    }
    const outcome = state.presetRename as PresetRenameOutcome | undefined;
    if (
      this.state.renameAsked &&
      outcome &&
      outcome.setlist === this.state.renameAsked.setlist &&
      outcome.number === this.state.renameAsked.number &&
      outcome.name === this.state.renameAsked.name &&
      outcome.state !== "asked"
    ) {
      if (outcome.state === "failed")
        this.deps.toast(
          "HX Edit did not rename " + number3(this.state.renameAsked.number) + " on the Floor. Its name is as it was.",
        );
      if (this.state.pendingName && this.state.pendingName.key === this.state.renameAsked.key)
        this.state.pendingName = null;
      this.state.renameAsked = null;
      this.views.invalidateLists();
    }
    const presets = state.presets;
    if (Array.isArray(presets) && presets.length && setlistOfState(state) !== null) {
      this.state.loadedNames = { setlist: setlistOfState(state), names: presets };
      this.state.seenNames[setlistOfState(state) as number] = presets;
    }
    const looking = state.looking as { state?: string; names?: unknown[]; setlist?: number } | null | undefined;
    if (looking && looking.state === "ok" && Array.isArray(looking.names) && looking.setlist !== undefined)
      this.state.seenNames[looking.setlist] = looking.names;
    if (this.state.lookAt !== null && this.state.lookAt === setlistOfState(state)) this.state.lookAt = null;
    const clearNote = state.clearNote as { at?: number; text?: string } | undefined;
    if (clearNote && clearNote.at !== this.state.seenClearNote) {
      this.state.seenClearNote = clearNote.at as number;
      this.deps.stickyNote(String(clearNote.text || ""));
    }
    if (
      before !== after ||
      this.state.savedMark.key !== after ||
      (typeof this.state.savedMark.at !== "number" && typeof state.undoAt === "number")
    ) {
      this.state.savedMark = {
        key: after,
        at: (state.undoAt as number | undefined) ?? null,
        settle: this.now() + WORKBENCH_LOAD_SETTLE_MS,
      };
    } else {
      this.state.savedMark = workbenchSettledMark(
        this.state.savedMark,
        after,
        state.undoAt,
        this.now(),
        this.deps.getEditAskedAt(),
      ) as SavedMark;
    }
    this.state.savedMark = workbenchPreviewMark(
      this.state.savedMark,
      after,
      state.undoAt,
      state.previewEnded as { from?: number; to?: number; at?: number } | null,
      this.now(),
    ) as SavedMark;
  }

  private previewOn(): string {
    return workbenchPreviewOn(
      this.deps.server.state as unknown as { previewing?: boolean } | null,
      this.deps.levelsService.floor,
      this.deps.server.toneTray as Record<string, unknown> | null,
    );
  }

  private saveNow(): void {
    const state = this.deps.server.state;
    if (state && state.preset && typeof state.undoAt === "number")
      this.state.savedMark = { key: presetWordOf(state), at: state.undoAt };
    this.deps.ask("save", { confirm: true });
    const pending = pendingHereOf(this.state.pendingName, presetWordOf(state));
    if (pending && state?.preset) {
      const ask = { key: pending.key, setlist: state.preset.setlist, number: state.preset.number, name: pending.name };
      this.state.renameAsked = ask;
      setTimeout(() => {
        const current = this.deps.server.state;
        if (current && presetWordOf(current) === ask.key && this.state.renameAsked === ask) {
          this.deps.ask("rename", { what: "preset", setlist: ask.setlist, number: ask.number, name: ask.name });
        } else if (this.state.renameAsked === ask) this.state.renameAsked = null;
      }, SAVE_WAIT_MS);
    }
    this.views.drawBar();
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }
}

function namesLength(state: State): number {
  const setlists = state.setlists as { names?: unknown } | undefined;
  return setlists && Array.isArray(setlists.names) ? setlists.names.length : 0;
}
