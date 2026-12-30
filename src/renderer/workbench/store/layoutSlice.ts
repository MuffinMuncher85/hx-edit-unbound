// Workbench layout slice: view places, rail, drawer, stage, app menu, header, mini strip and tool card.

import type {
  AppMenuModel,
  DrawerModel,
  MiniRowModel,
  RailModel,
  StageModel,
  ToolCardModel,
  ViewFrame,
  ViewHeaderModel,
} from "../models";
import type { WorkbenchSliceCreator } from "./types";

export interface LayoutSlice {
  view: ViewFrame | null;
  rail: RailModel | null;
  drawer: DrawerModel | null;
  stage: StageModel | null;
  appMenu: AppMenuModel | null;
  viewHeader: ViewHeaderModel | null;
  mini: MiniRowModel[] | null;
  tool: ToolCardModel | null;
  toneOpenError: string | null;
  setView(view: ViewFrame | null): void;
  setRail(rail: RailModel | null): void;
  setDrawer(drawer: DrawerModel | null): void;
  setStage(stage: StageModel | null): void;
  setAppMenu(appMenu: AppMenuModel | null): void;
  setViewHeader(viewHeader: ViewHeaderModel | null): void;
  setMini(mini: MiniRowModel[] | null): void;
  setTool(tool: ToolCardModel | null): void;
  setToneOpenError(toneOpenError: string | null): void;
}

export const createLayoutSlice: WorkbenchSliceCreator<LayoutSlice> = (set) => ({
  view: null,
  rail: null,
  drawer: null,
  stage: null,
  appMenu: null,
  viewHeader: null,
  mini: null,
  tool: null,
  toneOpenError: null,
  /** Publishes the active layout places (layout, full, half, drawer, rail, sidebar). */
  setView: (view) => set({ view }),
  /** Publishes the left tool rail view model. */
  setRail: (rail) => set({ rail }),
  /** Publishes the captures/IRs side drawer view model. */
  setDrawer: (drawer) => set({ drawer }),
  /** Publishes the stage layout backdrop plate and focus point. */
  setStage: (stage) => set({ stage }),
  /** Publishes or closes the top-left layout and menu popover. */
  setAppMenu: (appMenu) => set({ appMenu }),
  /** Publishes the full-view top header bar. */
  setViewHeader: (viewHeader) => set({ viewHeader }),
  /** Publishes the mini signal-chain strip shown in full-view headers. */
  setMini: (mini) => set({ mini }),
  /** Publishes the lower-half tool card. */
  setTool: (tool) => set({ tool }),
  /** Publishes or clears the TONE3000 open-failure note. */
  setToneOpenError: (toneOpenError) => set({ toneOpenError }),
});
