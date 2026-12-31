// Workbench views slice: the concrete view models of the full/half work-area views.

import type { LevelsViewModel, LookViewModel, ToneTrayModel } from "../view-models";
import type { LibraryViewModel } from "../components/views/library/libraryTypes";
import type { WorkbenchSliceCreator } from "./types";

export interface ViewsSlice {
  lookView: LookViewModel | null;
  levelsView: LevelsViewModel | null;
  libraryView: LibraryViewModel | null;
  toneView: ToneTrayModel | null;
  setLookView(lookView: LookViewModel | null): void;
  setLevelsView(levelsView: LevelsViewModel | null): void;
  setLibraryView(libraryView: LibraryViewModel | null): void;
  setToneView(toneView: ToneTrayModel | null): void;
}

export const createViewsSlice: WorkbenchSliceCreator<ViewsSlice> = (set) => ({
  lookView: null,
  levelsView: null,
  libraryView: null,
  toneView: null,
  /** Publishes the Floor Look view model. */
  setLookView: (lookView) => set({ lookView }),
  /** Publishes the Levels view model. */
  setLevelsView: (levelsView) => set({ levelsView }),
  /** Publishes the library (captures/IRs) view model. */
  setLibraryView: (libraryView) => set({ libraryView }),
  /** Publishes the TONE3000 tray view model. */
  setToneView: (toneView) => set({ toneView }),
});
