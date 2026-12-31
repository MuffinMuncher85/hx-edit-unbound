// Workbench inspector slice: the selected block's inspector view model.

import type { InspectorModel } from "../models";
import type { WorkbenchSliceCreator } from "./types";

export interface InspectorSlice {
  inspector: InspectorModel | null;
  setInspector(inspector: InspectorModel | null): void;
}

export const createInspectorSlice: WorkbenchSliceCreator<InspectorSlice> = (set) => ({
  inspector: null,
  /** Publishes the typed inspector view model for the selected block. */
  setInspector: (inspector) => set({ inspector }),
});
