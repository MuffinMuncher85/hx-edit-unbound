// Preset navigation: the top bar's preset and snapshot controls, renaming, the Save/leave flow, setlist browsing, pins
// and the whole-setlist view.

import { lookingAtOf, presetListAtOf, setlistOfState, shownSetlistOf } from "./PresetNavigationHelpers";
import type { PresetNavigationDeps } from "./PresetNavigationTypes";
import { PresetNavigationState } from "./PresetNavigationState";
import { PresetNavigationViewService } from "./PresetNavigationViewService";
import { PresetNavigationFlow } from "./PresetNavigationFlow";
import type { PresetRenameContext } from "./PresetNavigationRenames";
import {
  beginPresetRename,
  beginSnapshotRename,
  finishPresetRename,
  finishSnapshotRename,
  snapshotShown,
} from "./PresetNavigationRenames";

export type { PresetNavigationDeps } from "./PresetNavigationTypes";

export class PresetNavigationService {
  presetListOpen = false;
  private readonly state = new PresetNavigationState();
  private readonly views: PresetNavigationViewService;
  private readonly flow: PresetNavigationFlow;
  private readonly renameContext: PresetRenameContext;

  /** Initializes the PresetNavigationService instance and its dependencies. */
  constructor(private readonly deps: PresetNavigationDeps) {
    this.views = new PresetNavigationViewService({
      deps: this.deps,
      /** Returns the pending name. */
      getPendingName: () => this.state.pendingName,
      /** Returns the saved mark. */
      getSavedMark: () => this.state.savedMark,
      /** Returns the look at. */
      getLookAt: () => this.state.lookAt,
      /** Returns the loaded names. */
      getLoadedNames: () => this.state.loadedNames,
      /** Returns the seen names. */
      getSeenNames: () => this.state.seenNames,
      /** Returns the snap group. */
      getSnapGroup: () => this.state.snapGroup,
      /** Checks whether the value is a pinned. */
      isPinned: (number, setlist) => this.isPinned(number, setlist),
      /** Checks whether the value is a preset list open. */
      isPresetListOpen: () => this.presetListOpen,
      /** Closes the presets. */
      closePresets: () => this.closePresets(),
      /** Returns the snapshot name. */
      snapshotName: (index, saved) => snapshotShown(this.renameContext, index, saved),
      /** Implements the `now` helper in the preset navigation service module. */
      now: () => this.now(),
    });
    this.renameContext = {
      state: this.state,
      deps: this.deps,
      views: this.views,
      /** Closes the presets. */
      closePresets: () => this.closePresets(),
      /** Implements the `drawBar` helper in the preset navigation service module. */
      drawBar: () => this.drawBar(),
      /** Implements the `now` helper in the preset navigation service module. */
      now: () => this.now(),
    };
    this.flow = new PresetNavigationFlow(this.state, this.deps, this.views, () => this.presetListOpen);
  }

  /** Checks whether the value is a preset renaming. */
  isPresetRenaming(): boolean {
    return !!this.state.presetRename;
  }

  /** Checks whether the value is a leaving. */
  isLeaving(): boolean {
    return this.state.leaving;
  }

  /** Implements the `snapshot` helper in the preset navigation service module. */
  snapshot(index: number): void {
    this.deps.ask("snapshot", index);
  }

  /** Sets the snap group. */
  setSnapGroup(group: number): void {
    this.state.snapGroup = group;
    this.drawBar();
  }

  /** Implements the `drawBar` helper in the preset navigation service module. */
  drawBar(): void {
    this.views.drawBar();
  }

  /** Opens the presets. */
  openPresets(): void {
    this.deps.closeMenu();
    this.views.resetPresetsList();
    this.presetListOpen = true;
    this.deps.dispatch({ type: "preset-list-open", open: true });
    this.views.fillPresets();
    this.deps.syncTool();
  }

  /** Closes the presets. */
  closePresets(keepLook?: boolean): void {
    this.presetListOpen = false;
    this.deps.dispatch({ type: "preset-list-open", open: false });
    this.deps.syncTool();
    if (!keepLook) this.letLookGo();
  }

  /** Starts the rename. */
  startRename(what: string, index?: number): void {
    const state = this.deps.server.state;
    if (!this.deps.server.visible || !state || !state.preset || this.state.leaving) return;
    if (what === "snapshot") {
      this.beginSnapshotRename(index ?? 0);
      return;
    }
    if (what === "preset") this.beginPresetRename();
  }

  /** Implements the `beginSnapshotRename` helper in the preset navigation service module. */
  beginSnapshotRename(index: number): void {
    beginSnapshotRename(this.renameContext, index);
  }

  /** Implements the `finishSnapshotRename` helper in the preset navigation service module. */
  finishSnapshotRename(value: string, keep: boolean): void {
    finishSnapshotRename(this.renameContext, value, keep);
  }

  /** Implements the `beginPresetRename` helper in the preset navigation service module. */
  beginPresetRename(): void {
    beginPresetRename(this.renameContext);
  }

  /** Implements the `finishPresetRename` helper in the preset navigation service module. */
  finishPresetRename(value: string, keep: boolean): void {
    finishPresetRename(this.renameContext, value, keep);
  }

  /** Implements the `leaveAnswer` helper in the preset navigation service module. */
  leaveAnswer(answer: string | null | undefined): void {
    this.flow.leaveAnswer(answer);
  }

  /** Resets the on pins. */
  resetOnPins(): void {
    this.views.invalidateLists();
    if (this.presetListOpen) this.views.fillPresets();
  }

  /** Implements the `suspendQuiet` helper in the preset navigation service module. */
  suspendQuiet(): void {
    this.deps.dispatch({ type: "ui", patch: { leave: null } });
  }

  /** Implements the `confirmSavePreset` helper in the preset navigation service module. */
  confirmSavePreset(): void {
    this.flow.confirmSavePreset();
  }

  /** Saves the preset. */
  savePreset(then?: (() => void) | null): void {
    this.flow.savePreset(then);
  }

  /** Implements the `holdSave` helper in the preset navigation service module. */
  holdSave(): void {
    this.flow.holdSave();
  }

  /** Loads the preset. */
  loadPreset(target: number | "previous" | "next" | { setlist: number; number: number }): void {
    this.flow.loadPreset(target);
  }

  /** Implements the `lookAtSetlist` helper in the preset navigation service module. */
  lookAtSetlist(index: number): void {
    this.flow.lookAtSetlist(index);
  }

  /** Implements the `settleLook` helper in the preset navigation service module. */
  settleLook(now?: boolean): void {
    this.flow.settleLook(now);
  }

  /** Implements the `letLookGo` helper in the preset navigation service module. */
  letLookGo(): boolean {
    return this.flow.letLookGo();
  }

  /** Implements the `presetListAt` helper in the preset navigation service module. */
  presetListAt(): number {
    return presetListAtOf(this.deps.server.state, this.state.lookAt);
  }

  /** Implements the `presetTarget` helper in the preset navigation service module. */
  presetTarget(number: number): number | { setlist: number; number: number } {
    const looking = lookingAtOf(this.state.lookAt, setlistOfState(this.deps.server.state));
    return looking === null ? number : { setlist: looking, number };
  }

  /** Clears the drawer query. */
  clearDrawerQuery(): void {
    this.views.clearDrawerQuery();
  }

  /** Sets the preset drawer query. */
  setPresetDrawerQuery(text: string): void {
    this.views.setPresetDrawerQuery(text);
  }

  /** Sets the grid query. */
  setGridQuery(text: string): void {
    this.views.setGridQuery(text);
  }

  /** Toggles the hide blank. */
  toggleHideBlank(): void {
    this.views.toggleHideBlank();
  }

  /** Toggles the pin. */
  togglePin(number: number): void {
    const shown = shownSetlistOf(this.state.lookAt, setlistOfState(this.deps.server.state));
    this.pin(number, !this.isPinned(number, shown), shown);
  }

  /** Toggles the current pin. */
  toggleCurrentPin(): void {
    const number = this.deps.server.state?.preset?.number;
    if (Number.isInteger(number)) this.pin(number as number, !this.isPinned(number as number));
  }

  /** Implements the `tick` helper in the preset navigation service module. */
  tick(): void {
    this.flow.tick();
  }

  /** Implements the `pin` helper in the preset navigation service module. */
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

  /** Checks whether the value is a pinned. */
  isPinned(number: number, setlist: number | null = setlistOfState(this.deps.server.state)): boolean {
    return setlist !== null && (this.deps.server.pins || []).includes(setlist + ":" + number);
  }

  /** Implements the `drawPresetDrawer` helper in the preset navigation service module. */
  drawPresetDrawer(): void {
    this.views.drawPresetDrawer();
  }

  /** Implements the `drawPresetGrid` helper in the preset navigation service module. */
  drawPresetGrid(): void {
    this.views.drawPresetGrid();
  }

  /** Handles the state. */
  handleState(before: string, after: string): void {
    this.flow.handleState(before, after);
  }

  /** Implements the `now` helper in the preset navigation service module. */
  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }
}
