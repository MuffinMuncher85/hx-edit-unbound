// Workbench preset slice: preset navigation chrome, banners, renames, snapshots and transport state.

import type {
  PresetBarModel,
  PresetDrawerModel,
  PresetListModel,
  PresetRenameModel,
  SnapshotRenameModel,
  SnapshotsModel,
  TransportModel,
} from "../models";
import type { PresetGridModel } from "../view-models";
import type { WorkbenchSliceCreator } from "./types";

export interface PresetSlice {
  presetBar: PresetBarModel | null;
  presetRename: PresetRenameModel | null;
  presetList: PresetListModel | null;
  presetListOpen: boolean;
  presetDrawer: PresetDrawerModel | null;
  presetGrid: PresetGridModel | null;
  snapshots: SnapshotsModel | null;
  snapshotRename: SnapshotRenameModel | null;
  transport: TransportModel | null;
  setPresetBar(presetBar: PresetBarModel | null): void;
  setPresetRename(presetRename: PresetRenameModel | null): void;
  setPresetList(presetList: PresetListModel | null): void;
  setPresetListOpen(open: boolean): void;
  setPresetDrawer(presetDrawer: PresetDrawerModel | null): void;
  setPresetGrid(presetGrid: PresetGridModel | null): void;
  setSnapshots(snapshots: SnapshotsModel | null): void;
  setSnapshotRename(snapshotRename: SnapshotRenameModel | null): void;
  setTransport(transport: TransportModel | null): void;
}

export const createPresetSlice: WorkbenchSliceCreator<PresetSlice> = (set) => ({
  presetBar: null,
  presetRename: null,
  presetList: null,
  presetListOpen: false,
  presetDrawer: null,
  presetGrid: null,
  snapshots: null,
  snapshotRename: null,
  transport: null,
  /** Publishes the top-bar preset readout. */
  setPresetBar: (presetBar) => set({ presetBar }),
  /** Publishes or clears the inline preset rename session. */
  setPresetRename: (presetRename) => set({ presetRename }),
  /** Publishes the preset dropdown rows and setlists. */
  setPresetList: (presetList) => set({ presetList }),
  /** Opens or closes the preset dropdown. */
  setPresetListOpen: (open) => set({ presetListOpen: open }),
  /** Publishes the presets side drawer view model. */
  setPresetDrawer: (presetDrawer) => set({ presetDrawer }),
  /** Publishes the whole-setlist preset grid view model. */
  setPresetGrid: (presetGrid) => set({ presetGrid }),
  /** Publishes the top-bar snapshot buttons. */
  setSnapshots: (snapshots) => set({ snapshots }),
  /** Publishes or clears the inline snapshot rename session. */
  setSnapshotRename: (snapshotRename) => set({ snapshotRename }),
  /** Publishes undo/redo state and the tempo readout. */
  setTransport: (transport) => set({ transport }),
});
