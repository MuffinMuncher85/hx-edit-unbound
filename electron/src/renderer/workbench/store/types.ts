// Shared type contracts for the modular Workbench Zustand store.

import type { StateCreator, StoreApi } from "zustand";
import type { SelectionRef } from "../../../domain/workbench/chain/selection";
import type { ServerSlice } from "./serverSlice";
import type { ChainSlice } from "./chainSlice";
import type { InspectorSlice } from "./inspectorSlice";
import type { LayoutSlice } from "./layoutSlice";
import type { PresetSlice } from "./presetSlice";
import type { ViewsSlice } from "./viewsSlice";
import type { OverlaySlice } from "./overlaySlice";

export interface WorkbenchStoreOptions {
  visible?: boolean;
}

export interface OptimisticSnapshotRestore {
  selected?: SelectionRef | null;
  values?: Record<string, number>;
  assign?: unknown;
}

export type WorkbenchStore = ServerSlice &
  ChainSlice &
  InspectorSlice &
  LayoutSlice &
  PresetSlice &
  ViewsSlice &
  OverlaySlice;

export type WorkbenchStoreApi = StoreApi<WorkbenchStore>;

export type WorkbenchSliceCreator<T> = StateCreator<WorkbenchStore, [], [], T>;
