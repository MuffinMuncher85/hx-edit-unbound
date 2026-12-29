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
      snapshotName: (index, saved) => snapshotShown(this.renameContext, index, saved),
      now: () => this.now(),
    });
    this.renameContext = {
      state: this.state,
      deps: this.deps,
      views: this.views,
      closePresets: () => this.closePresets(),
      drawBar: () => this.drawBar(),
      now: () => this.now(),
    };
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
    beginSnapshotRename(this.renameContext, index);
  }

  finishSnapshotRename(value: string, keep: boolean): void {
    finishSnapshotRename(this.renameContext, value, keep);
  }

  beginPresetRename(): void {
    beginPresetRename(this.renameContext);
  }

  finishPresetRename(value: string, keep: boolean): void {
    finishPresetRename(this.renameContext, value, keep);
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
