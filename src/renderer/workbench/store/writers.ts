// Typed, store-bound writer callbacks handed to the Workbench's imperative services.

import type { WorkbenchStore, WorkbenchStoreApi } from "./types";

/** Writers for the chain, inspector and full-view slices. */
function panelWriters(state: WorkbenchStore) {
  return {
    setBoard: state.setBoard,
    setInspector: state.setInspector,
    setLookView: state.setLookView,
    setLevelsView: state.setLevelsView,
    setLibraryView: state.setLibraryView,
    setToneView: state.setToneView,
    setPicturePicker: state.setPicturePicker,
  };
}

/** Writers for the layout and chrome slices. */
function layoutWriters(state: WorkbenchStore) {
  return {
    setView: state.setView,
    setRail: state.setRail,
    setDrawer: state.setDrawer,
    setStage: state.setStage,
    setAppMenu: state.setAppMenu,
    setViewHeader: state.setViewHeader,
    setMini: state.setMini,
    setTool: state.setTool,
    setToneOpenError: state.setToneOpenError,
  };
}

/** Writers for the preset navigation slices. */
function presetWriters(state: WorkbenchStore) {
  return {
    setPresetBar: state.setPresetBar,
    setPresetRename: state.setPresetRename,
    setPresetList: state.setPresetList,
    setPresetListOpen: state.setPresetListOpen,
    setPresetDrawer: state.setPresetDrawer,
    setPresetGrid: state.setPresetGrid,
    setSnapshots: state.setSnapshots,
    setSnapshotRename: state.setSnapshotRename,
    setTransport: state.setTransport,
    setLeave: state.setLeave,
  };
}

/** Creates the per-store writer bundle used by the Workbench facade services. */
export function createWorkbenchWriters(store: WorkbenchStoreApi) {
  const state = store.getState();
  return {
    ...panelWriters(state),
    ...layoutWriters(state),
    ...presetWriters(state),
    setLibraryDrag: state.setLibraryDrag,
    /** Publishes the kept scene-pin preference into the immutable server snapshot. */
    setScenePinned: (pinned: boolean) => {
      const current = store.getState().server;
      store.getState().applyServerMessage({ type: "options", options: { ...current.options, scenePin: pinned } });
    },
    /** Clears the TONE3000 tray through the single server message path. */
    clearToneTray: () => {
      store.getState().applyServerMessage({ type: "session", kind: "toneEnded" });
    },
  };
}

export type WorkbenchWriters = ReturnType<typeof createWorkbenchWriters>;
