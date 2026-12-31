// Preset navigation's view models and their render caches: the bar, list, drawer and whole-setlist grid.

import type { PendingName } from "../../../domain/workbench/presets/names";
import type { SavedMark } from "../../../domain/workbench/presets/save-state";
import type { PresetNavigationDeps } from "./PresetNavigationTypes";
import type { PresetBarModel, PresetDrawerModel, PresetListModel, SnapshotsModel, TransportModel } from "../models";
import type { PresetGridModel } from "../view-models";
import { presetGridInput, presetListState } from "./PresetNavigationListState";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import {
  buildPresetBar,
  buildPresetDrawer,
  buildPresetGrid,
  buildPresetList,
  buildSnapshotsModel,
  buildTransportModel,
} from "./PresetNavigationViews";
import {
  changedHereOf,
  loadedPresetsOf,
  lookingAtOf,
  pendingHereOf,
  pendingRowOf,
  presetShownNameOf,
  presetWordOf,
  setlistNameOf,
  setlistNamesOf,
  setlistOfState,
} from "./PresetNavigationHelpers";

export interface PresetViewDeps {
  deps: PresetNavigationDeps;
  getPendingName: () => PendingName | null;
  getSavedMark: () => SavedMark;
  getLookAt: () => number | null;
  getLoadedNames: () => { setlist: number | null; names: unknown[] | null };
  getSeenNames: () => Record<number, unknown[]>;
  getSnapGroup: () => number | null;
  isPinned: (number: number, setlist?: number | null) => boolean;
  isPresetListOpen: () => boolean;
  closePresets: () => void;
  snapshotName: (index: number, saved: string) => string;
  now: () => number;
}

export class PresetNavigationViewService {
  private shownPresets = "";
  private shownGrid = "";
  private gridQuery = "";
  private gridQueryText = "";
  private hideBlank = false;
  private presetQuery = "";
  private presetQueryText = "";
  private shownPresetDrawer = "";

  /** Initializes the PresetNavigationViewService instance and its dependencies. */
  constructor(private readonly source: PresetViewDeps) {}

  /** Returns the deps value. */
  private get deps(): PresetNavigationDeps {
    return this.source.deps;
  }

  /** Resets the presets list. */
  resetPresetsList(): void {
    this.shownPresets = "";
  }

  /** Implements the `invalidateLists` helper in the preset navigation view service module. */
  invalidateLists(): void {
    this.shownPresets = "";
    this.shownGrid = "";
    this.shownPresetDrawer = "";
  }

  /** Clears the drawer query. */
  clearDrawerQuery(): void {
    this.presetQuery = "";
    this.presetQueryText = "";
  }

  /** Sets the preset drawer query. */
  setPresetDrawerQuery(text: string): void {
    this.presetQueryText = String(text || "");
    this.presetQuery = this.presetQueryText.trim().toLowerCase();
    this.drawPresetDrawer();
  }

  /** Sets the grid query. */
  setGridQuery(text: string): void {
    this.gridQueryText = String(text || "");
    this.gridQuery = this.gridQueryText.trim().toLowerCase();
    this.drawPresetGrid();
  }

  /** Toggles the hide blank. */
  toggleHideBlank(): void {
    this.hideBlank = !this.hideBlank;
    this.drawPresetGrid();
  }

  /** Implements the `drawBar` helper in the preset navigation view service module. */
  drawBar(): void {
    const state = this.deps.server.state;
    if (!state) return;
    const preset = state.preset;
    const word = presetWordOf(state);
    const pending = pendingHereOf(this.source.getPendingName(), word);
    const listed =
      !!preset &&
      (!!loadedPresetsOf(state, this.source.getLoadedNames(), setlistOfState(state)) ||
        setlistNamesOf(state).length > 0);
    this.deps.setPresetBar(
      buildPresetBar({
        state,
        listed,
        number: preset ? String(preset.number).padStart(3, "0") : "",
        name: preset ? presetShownNameOf(state, pending) : "Waiting for HX Edit",
        nameTitle: pending ? "Renamed here: the Floor gets this name at the next Save" : "",
        setlist: preset && Number.isInteger(preset.setlist) ? setlistNameOf(state, preset.setlist) : " ",
        edited: changedHereOf(state, word, this.source.getSavedMark(), this.source.getPendingName()),
      }) as unknown as PresetBarModel,
    );
    if (!listed) this.source.closePresets();
    else if (this.source.isPresetListOpen()) this.fillPresets();
    this.dispatchTransport(state);
  }

  /** Implements the `dispatchTransport` helper in the preset navigation view service module. */
  private dispatchTransport(state: NonNullable<ServerSnapshot["state"]>): void {
    const can = this.deps.historyService.offers(state as unknown as { undo?: unknown; redo?: unknown });
    this.deps.setTransport(
      buildTransportModel(
        state,
        can,
        this.deps.historyService.isBusy("undo"),
        this.deps.historyService.isBusy("redo"),
      ) as unknown as TransportModel,
    );
    this.deps.setSnapshots(
      buildSnapshotsModel(state, this.source.getSnapGroup(), (index, saved) =>
        this.source.snapshotName(index, saved),
      ) as unknown as SnapshotsModel,
    );
  }

  /** Fills the presets. */
  fillPresets(): void {
    if (!this.source.isPresetListOpen()) return;
    const list = presetListState(this.deps, this.source);
    const built = buildPresetList({
      names: list.names,
      lists: list.lists,
      shown: list.shown,
      setlistOf: list.setlistOf,
      at: list.at,
      top: list.top,
      read: list.read,
      seenNames: this.source.getSeenNames(),
      left: this.deps.presetButtonLeft(),
      /** Implements the `pendingRow` helper in the preset navigation view service module. */
      pendingRow: (index, names) =>
        pendingRowOf(
          index,
          names,
          list.state,
          lookingAtOf(list.lookAt, list.setlistOf),
          pendingHereOf(this.source.getPendingName(), list.word),
        ),
      /** Returns the setlist name. */
      setlistName: (index) => setlistNameOf(list.state, index),
    });
    if (built.key === this.shownPresets) return;
    this.shownPresets = built.key;
    this.deps.setPresetList(built.list as unknown as PresetListModel);
  }

  /** Implements the `drawPresetDrawer` helper in the preset navigation view service module. */
  drawPresetDrawer(): void {
    const list = presetListState(this.deps, this.source);
    const lookAt = lookingAtOf(list.lookAt, list.setlistOf);
    const built = buildPresetDrawer({
      names: list.names,
      lists: list.lists,
      shown: list.shown,
      setlistOf: list.setlistOf,
      at: list.at,
      top: list.top,
      read: list.read,
      seenNames: this.source.getSeenNames(),
      left: this.deps.presetButtonLeft(),
      /** Implements the `pendingRow` helper in the preset navigation view service module. */
      pendingRow: (index, names) =>
        pendingRowOf(index, names, list.state, lookAt, pendingHereOf(this.source.getPendingName(), list.word)),
      /** Returns the setlist name. */
      setlistName: (index) => setlistNameOf(list.state, index),
      query: this.presetQuery,
      queryText: this.presetQueryText,
      pins: this.deps.server.pins,
      preset: list.state?.preset,
      lookingAt: lookAt,
      /** Checks whether the value is a pinned. */
      isPinned: (number, setlist) => this.source.isPinned(number, setlist),
      canExpandPresets: this.deps.canExpandPresets,
      expandIcon: this.deps.expandIcon,
    });
    if (built.key === this.shownPresetDrawer) return;
    this.shownPresetDrawer = built.key;
    this.deps.setPresetDrawer(built.data as unknown as PresetDrawerModel);
  }

  /** Implements the `drawPresetGrid` helper in the preset navigation view service module. */
  drawPresetGrid(): void {
    const state = this.deps.server.state;
    const view = this.deps.getView();
    if (view.full !== "presets" || !this.deps.server.catalog || !state) return;
    const list = presetListState(this.deps, this.source);
    const pending = pendingHereOf(this.source.getPendingName(), list.word);
    const query = { query: this.gridQuery, queryText: this.gridQueryText, hideBlank: this.hideBlank };
    const built = buildPresetGrid(this.deps, presetGridInput(this.deps, this.source, list, state, pending, query));
    if (built.key === this.shownGrid) return;
    this.shownGrid = built.key;
    this.deps.dispatchViewHeader(
      "presets",
      this.deps.presetsSubtitle() +
        (built.namesLength ? " · " + built.used + " of " + built.namesLength + " in use" : ""),
    );
    this.deps.setPresetGrid(built.grid as unknown as PresetGridModel);
  }
}
