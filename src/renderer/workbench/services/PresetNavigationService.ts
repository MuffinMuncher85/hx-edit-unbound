// Preset navigation: the top bar's preset and snapshot controls, renaming, the Save/leave flow, setlist browsing, pins
// and the whole-setlist view.

import {
  WORKBENCH_NAME_LIMITS,
  workbenchNameDone,
  workbenchNameTyped,
  workbenchPendingNamed,
} from "../../../domain/workbench";
import {
  lookingAtOf,
  pendingHereOf,
  presetListAtOf,
  presetShownNameOf,
  presetWordOf,
  setlistOfState,
  shownSetlistOf,
} from "./PresetNavigationHelpers";
import type { PresetNavigationDeps } from "./PresetNavigationTypes";
import { PRESET_RENAME_UNAVAILABLE, RENAME_WAIT_MS } from "./PresetNavigationTypes";
import { PresetNavigationState } from "./PresetNavigationState";
import { PresetNavigationViewService } from "./PresetNavigationViewService";
import { PresetNavigationFlow } from "./PresetNavigationFlow";

export type { PresetNavigationDeps } from "./PresetNavigationTypes";

export class PresetNavigationService {
  presetListOpen = false;
  private readonly state = new PresetNavigationState();
  private readonly views: PresetNavigationViewService;
  private readonly flow: PresetNavigationFlow;

  constructor(private readonly deps: PresetNavigationDeps) {
    this.views = new PresetNavigationViewService({
      deps: this.deps,
      getPendingName: () => this.state.pendingName,
      getSavedMark: () => this.state.savedMark,
      getLookAt: () => this.state.lookAt,
      getLoadedNames: () => this.state.loadedNames,
      getSeenNames: () => this.state.seenNames,
      getSnapGroup: () => this.state.snapGroup,
      isPinned: (number, setlist) => this.isPinned(number, setlist),
      isPresetListOpen: () => this.presetListOpen,
      closePresets: () => this.closePresets(),
      snapshotName: (index, saved) => this.snapshotShown(index, saved),
      now: () => this.now(),
    });
    this.flow = new PresetNavigationFlow(this.state, this.deps, this.views, () => this.presetListOpen);
  }

  isPresetRenaming(): boolean {
    return !!this.state.presetRename;
  }

  isLeaving(): boolean {
    return this.state.leaving;
  }

  snapshot(index: number): void {
    this.deps.ask("snapshot", index);
  }

  setSnapGroup(group: number): void {
    this.state.snapGroup = group;
    this.drawBar();
  }

  drawBar(): void {
    this.views.drawBar();
  }

  openPresets(): void {
    this.deps.closeMenu();
    this.views.resetPresetsList();
    this.presetListOpen = true;
    this.deps.dispatch({ type: "preset-list-open", open: true });
    this.views.fillPresets();
    this.deps.syncTool();
  }

  closePresets(keepLook?: boolean): void {
    this.presetListOpen = false;
    this.deps.dispatch({ type: "preset-list-open", open: false });
    this.deps.syncTool();
    if (!keepLook) this.letLookGo();
  }

  startRename(what: string, index?: number): void {
    const state = this.deps.server.state;
    if (!this.deps.server.visible || !state || !state.preset || this.state.leaving) return;
    if (what === "snapshot") {
      this.beginSnapshotRename(index ?? 0);
      return;
    }
    if (what === "preset") this.beginPresetRename();
  }

  beginSnapshotRename(index: number): void {
    const state = this.deps.server.state;
    if (!this.deps.server.visible || !state || !state.preset || this.state.snapRename || this.state.leaving) return;
    const limit = WORKBENCH_NAME_LIMITS.snapshot;
    const before = (state.snapshots || [])[index];
    if (!limit || typeof before !== "string") return;
    this.closePresets();
    this.deps.closeMenu();
    this.state.snapRename = { index, before, limit, preset: presetWordOf(state) };
    this.deps.dispatch({ type: "snapshot-rename", rename: { index, value: workbenchNameTyped(before, limit), limit } });
  }

  finishSnapshotRename(value: string, keep: boolean): void {
    const pending = this.state.snapRename;
    if (!pending) return;
    this.state.snapRename = null;
    this.deps.dispatch({ type: "snapshot-rename", rename: null });
    if (keep) {
      const name = workbenchNameDone(value, pending.before, pending.limit);
      if (name) {
        this.state.renamed = {
          index: pending.index as number,
          name,
          preset: presetWordOf(this.deps.server.state),
          until: this.now() + RENAME_WAIT_MS,
        };
        this.deps.ask("rename", { what: "snapshot", index: pending.index, name });
        setTimeout(() => {
          if (this.deps.server.state) this.drawBar();
        }, RENAME_WAIT_MS + 100);
        this.views.invalidateLists();
        this.deps.render();
      }
    }
    if (this.deps.server.state) this.drawBar();
  }

  beginPresetRename(): void {
    const state = this.deps.server.state;
    if (!this.deps.server.visible || !state || !state.preset || this.state.presetRename || this.state.leaving) return;
    const limit = WORKBENCH_NAME_LIMITS.preset;
    const before = presetShownNameOf(state, pendingHereOf(this.state.pendingName, presetWordOf(state)));
    if (!limit || typeof before !== "string") return;
    this.closePresets();
    this.deps.closeMenu();
    const word = presetWordOf(state);
    this.state.presetRename = { before, limit, preset: word };
    this.deps.dispatch({
      type: "preset-rename",
      rename: { preset: word, value: workbenchNameTyped(before, limit), limit },
    });
  }

  finishPresetRename(value: string, keep: boolean): void {
    const pending = this.state.presetRename;
    if (!pending) return;
    this.state.presetRename = null;
    this.deps.dispatch({ type: "preset-rename", rename: null });
    if (keep) {
      const name = workbenchNameDone(value, pending.before, pending.limit);
      const state = this.deps.server.state;
      if (name && state?.presetRenameReady !== true) this.deps.toast(PRESET_RENAME_UNAVAILABLE);
      else if (name && state?.preset)
        this.state.pendingName = workbenchPendingNamed(presetWordOf(state), name, state.preset.name);
      if (name) {
        this.views.invalidateLists();
        this.deps.render();
      }
    }
    if (this.deps.server.state) this.drawBar();
  }

  leaveAnswer(answer: string | null | undefined): void {
    this.flow.leaveAnswer(answer);
  }

  resetOnPins(): void {
    this.views.invalidateLists();
    if (this.presetListOpen) this.views.fillPresets();
  }

  suspendQuiet(): void {
    this.deps.dispatch({ type: "ui", patch: { leave: null } });
  }

  private snapshotShown(index: number, name: string): string {
    if (!this.state.renamed) return name;
    const state = this.deps.server.state;
    if (
      this.state.renamed.preset !== presetWordOf(state) ||
      ((state?.snapshots || [])[this.state.renamed.index] as unknown as string) === this.state.renamed.name
    ) {
      this.state.renamed = null;
      return name;
    }
    if (this.now() > this.state.renamed.until) {
      this.deps.toast("HX Edit did not rename snapshot " + (this.state.renamed.index + 1) + ". Its name is as it was.");
      this.state.renamed = null;
      return name;
    }
    return this.state.renamed.index === index ? this.state.renamed.name : name;
  }

  confirmSavePreset(): void {
    this.flow.confirmSavePreset();
  }

  savePreset(then?: (() => void) | null): void {
    this.flow.savePreset(then);
  }

  holdSave(): void {
    this.flow.holdSave();
  }

  loadPreset(target: number | "previous" | "next" | { setlist: number; number: number }): void {
    this.flow.loadPreset(target);
  }

  lookAtSetlist(index: number): void {
    this.flow.lookAtSetlist(index);
  }

  settleLook(now?: boolean): void {
    this.flow.settleLook(now);
  }

  letLookGo(): boolean {
    return this.flow.letLookGo();
  }

  presetListAt(): number {
    return presetListAtOf(this.deps.server.state, this.state.lookAt);
  }

  presetTarget(number: number): number | { setlist: number; number: number } {
    const looking = lookingAtOf(this.state.lookAt, setlistOfState(this.deps.server.state));
    return looking === null ? number : { setlist: looking, number };
  }

  clearDrawerQuery(): void {
    this.views.clearDrawerQuery();
  }

  setPresetDrawerQuery(text: string): void {
    this.views.setPresetDrawerQuery(text);
  }

  setGridQuery(text: string): void {
    this.views.setGridQuery(text);
  }

  toggleHideBlank(): void {
    this.views.toggleHideBlank();
  }

  togglePin(number: number): void {
    const shown = shownSetlistOf(this.state.lookAt, setlistOfState(this.deps.server.state));
    this.pin(number, !this.isPinned(number, shown), shown);
  }

  toggleCurrentPin(): void {
    const number = this.deps.server.state?.preset?.number;
    if (Number.isInteger(number)) this.pin(number as number, !this.isPinned(number as number));
  }

  tick(): void {
    this.flow.tick();
  }

  pin(number: number, on: boolean, setlist: number | null = setlistOfState(this.deps.server.state)): void {
    if (setlist === null) return;
    const key = setlist + ":" + number;
    const pins = Array.isArray(this.deps.server.pins) ? this.deps.server.pins : [];
    this.deps.server.pins = on ? pins.concat(pins.includes(key) ? [] : [key]) : pins.filter((entry) => entry !== key);
    this.deps.ask("pin", { setlist, number, on });
    this.views.invalidateLists();
    this.deps.render();
    if (this.presetListOpen) this.views.fillPresets();
  }

  isPinned(number: number, setlist: number | null = setlistOfState(this.deps.server.state)): boolean {
    return setlist !== null && (this.deps.server.pins || []).includes(setlist + ":" + number);
  }

  drawPresetDrawer(): void {
    this.views.drawPresetDrawer();
  }

  drawPresetGrid(): void {
    this.views.drawPresetGrid();
  }

  handleState(before: string, after: string): void {
    this.flow.handleState(before, after);
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }
}
