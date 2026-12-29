// Preset navigation's view models and their render caches: the bar, list, drawer and whole-setlist grid.

import type { PendingName } from "../../../domain/workbench/presets/names";
import type { SavedMark } from "../../../domain/workbench/presets/save-state";
import type { PresetNavigationDeps } from "./PresetNavigationTypes";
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
  namesInOf,
  pendingHereOf,
  pendingRowOf,
  pinnedInOf,
  presetListAtOf,
  presetShownNameOf,
  presetWordOf,
  setlistNameOf,
  setlistNamesOf,
  setlistOfState,
  shownSetlistOf,
  unsavedOf,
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

  constructor(private readonly source: PresetViewDeps) {}

  private get deps(): PresetNavigationDeps {
    return this.source.deps;
  }

  resetPresetsList(): void {
    this.shownPresets = "";
  }

  invalidateLists(): void {
    this.shownPresets = "";
    this.shownGrid = "";
    this.shownPresetDrawer = "";
  }

  clearDrawerQuery(): void {
    this.presetQuery = "";
    this.presetQueryText = "";
  }

  setPresetDrawerQuery(text: string): void {
    this.presetQueryText = String(text || "");
    this.presetQuery = this.presetQueryText.trim().toLowerCase();
    this.drawPresetDrawer();
  }

  setGridQuery(text: string): void {
    this.gridQueryText = String(text || "");
    this.gridQuery = this.gridQueryText.trim().toLowerCase();
    this.drawPresetGrid();
  }

  toggleHideBlank(): void {
    this.hideBlank = !this.hideBlank;
    this.drawPresetGrid();
  }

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
    this.deps.dispatch({
      type: "preset-bar",
      bar: buildPresetBar({
        state,
        listed,
        number: preset ? String(preset.number).padStart(3, "0") : "",
        name: preset ? presetShownNameOf(state, pending) : "Waiting for HX Edit",
        nameTitle: pending ? "Renamed here: the Floor gets this name at the next Save" : "",
        setlist: preset && Number.isInteger(preset.setlist) ? setlistNameOf(state, preset.setlist) : " ",
        edited: changedHereOf(state, word, this.source.getSavedMark(), this.source.getPendingName()),
      }),
    });
    if (!listed) this.source.closePresets();
    else if (this.source.isPresetListOpen()) this.fillPresets();
    const can = this.deps.historyService.offers(state as unknown as { undo?: unknown; redo?: unknown });
    this.deps.dispatch({
      type: "transport",
      transport: buildTransportModel(
        state,
        can,
        this.deps.historyService.isBusy("undo"),
        this.deps.historyService.isBusy("redo"),
      ),
    });
    this.deps.dispatch({
      type: "snapshots",
      snapshots: buildSnapshotsModel(state, this.source.getSnapGroup(), (index, saved) =>
        this.source.snapshotName(index, saved),
      ),
    });
  }

  fillPresets(): void {
    if (!this.source.isPresetListOpen()) return;
    const state = this.deps.server.state;
    const stateWord = presetWordOf(state);
    const lookAt = this.source.getLookAt();
    const lists = setlistNamesOf(state);
    const shown = shownSetlistOf(lookAt, setlistOfState(state));
    const read = namesInOf(state, this.source.getLoadedNames(), shown, setlistOfState(state));
    const names = read.names;
    const at = presetListAtOf(state, lookAt);
    const top = pinnedInOf(names, shown, this.source.isPinned);
    const built = buildPresetList({
      names,
      lists,
      shown,
      setlistOf: setlistOfState(state),
      at,
      top,
      read,
      seenNames: this.source.getSeenNames(),
      left: this.deps.presetButtonLeft(),
      pendingRow: (index, list) =>
        pendingRowOf(
          index,
          list,
          state,
          lookingAtOf(lookAt, setlistOfState(state)),
          pendingHereOf(this.source.getPendingName(), stateWord),
        ),
      setlistName: (index) => setlistNameOf(state, index),
    });
    if (built.key === this.shownPresets) return;
    this.shownPresets = built.key;
    this.deps.dispatch({ type: "preset-list", list: built.list });
  }

  drawPresetDrawer(): void {
    const state = this.deps.server.state;
    const lookAt = this.source.getLookAt();
    const word = presetWordOf(state);
    const lists = setlistNamesOf(state);
    const shown = shownSetlistOf(lookAt, setlistOfState(state));
    const read = namesInOf(state, this.source.getLoadedNames(), shown, setlistOfState(state));
    const names = read.names;
    const at = presetListAtOf(state, lookAt);
    const top = pinnedInOf(names, shown, this.source.isPinned);
    const built = buildPresetDrawer({
      names,
      lists,
      shown,
      setlistOf: setlistOfState(state),
      at,
      top,
      read,
      seenNames: this.source.getSeenNames(),
      left: this.deps.presetButtonLeft(),
      pendingRow: (index, list) =>
        pendingRowOf(
          index,
          list,
          state,
          lookingAtOf(lookAt, setlistOfState(state)),
          pendingHereOf(this.source.getPendingName(), word),
        ),
      setlistName: (index) => setlistNameOf(state, index),
      query: this.presetQuery,
      queryText: this.presetQueryText,
      pins: this.deps.server.pins,
      preset: state?.preset,
      lookingAt: lookingAtOf(lookAt, setlistOfState(state)),
      isPinned: (number, setlist) => this.source.isPinned(number, setlist),
      canExpandPresets: this.deps.canExpandPresets,
      expandIcon: this.deps.expandIcon,
    });
    if (built.key === this.shownPresetDrawer) return;
    this.shownPresetDrawer = built.key;
    this.deps.dispatch({ type: "preset-drawer", drawer: built.data });
  }

  drawPresetGrid(): void {
    const state = this.deps.server.state;
    const view = this.deps.getView();
    if (view.full !== "presets" || !this.deps.server.catalog || !state) return;
    const lookAt = this.source.getLookAt();
    const word = presetWordOf(state);
    const lists = setlistNamesOf(state);
    const shown = shownSetlistOf(lookAt, setlistOfState(state));
    const read = namesInOf(state, this.source.getLoadedNames(), shown, setlistOfState(state));
    const setlist = setlistOfState(state);
    const at = presetListAtOf(state, lookAt);
    const rows = this.deps.miniRows();
    const now = this.deps.blockFacts.current();
    const pending = pendingHereOf(this.source.getPendingName(), word);
    const built = buildPresetGrid(this.deps, {
      state,
      lists,
      shown,
      read,
      setlist,
      at,
      rows,
      now,
      pins: this.deps.server.pins,
      gridQuery: this.gridQuery,
      gridQueryText: this.gridQueryText,
      hideBlank: this.hideBlank,
      unsaved: unsavedOf(state, word, this.source.getSavedMark()),
      dsp: this.deps.server.dsp,
      isPinned: (number, owner) => this.source.isPinned(number, owner),
      setlistName: (index) => setlistNameOf(state, index),
      lookingAt: lookingAtOf(lookAt, setlist),
      pendingRow: (index, list) => pendingRowOf(index, list, state, lookingAtOf(lookAt, setlist), pending),
      presetShownName: () => presetShownNameOf(state, pending),
      pendingHere: () => !!pending,
      changedHere: () => changedHereOf(state, word, this.source.getSavedMark(), this.source.getPendingName()),
      toneTarget: () => this.deps.toneService.toneTarget(),
    });
    if (built.key === this.shownGrid) return;
    this.shownGrid = built.key;
    this.deps.dispatchViewHeader(
      "presets",
      this.deps.presetsSubtitle() +
        (built.namesLength ? " · " + built.used + " of " + built.namesLength + " in use" : ""),
    );
    this.deps.dispatch({ type: "preset-grid", grid: built.grid });
  }
}
