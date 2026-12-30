// Workbench chain slice: the signal-chain board and the in-flight library drag overlay.

import type { BoardModel } from "../board-models";
import type { LibraryDragModel } from "../models";
import type { WorkbenchSliceCreator } from "./types";

export interface ChainSlice {
  board: BoardModel | null;
  libraryDrag: LibraryDragModel | null;
  setBoard(board: BoardModel | null): void;
  setLibraryDrag(libraryDrag: LibraryDragModel | null): void;
}

export const createChainSlice: WorkbenchSliceCreator<ChainSlice> = (set) => ({
  board: null,
  libraryDrag: null,
  /** Publishes the typed chain board view model. */
  setBoard: (board) => set({ board }),
  /** Publishes or clears the pointer-tracked library drag ghost. */
  setLibraryDrag: (libraryDrag) => set({ libraryDrag }),
});
