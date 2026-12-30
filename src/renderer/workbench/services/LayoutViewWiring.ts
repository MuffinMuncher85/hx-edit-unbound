// Constructors for the layout sub-services that depend on the layout service's live view and layout.

import type { WorkbenchViewState } from "../../../domain/workbench/chain/layout";
import { LayoutDrawerService } from "./LayoutDrawerService";
import { LayoutRailService } from "./LayoutRailService";
import { LayoutStageService } from "./LayoutStageService";
import type { DrawerKind, LayoutViewDeps } from "./LayoutViewTypes";

/** Creates the layout stage. */
export function createLayoutStage(deps: LayoutViewDeps, getLayout: () => string): LayoutStageService {
  return new LayoutStageService({
    server: deps.server,
    setStage: deps.setStage,
    setScenePinned: deps.setScenePinned,
    ask: deps.ask,
    blockFacts: deps.blockFacts,
    chainService: deps.chainService,
    lookService: deps.lookService,
    getLayout,
  });
}

/** Creates the layout drawer. */
export function createLayoutDrawer(
  deps: LayoutViewDeps,
  drawers: Record<string, DrawerKind>,
  getView: () => WorkbenchViewState,
  getLayout: () => string,
): LayoutDrawerService {
  return new LayoutDrawerService({
    server: deps.server,
    setDrawer: deps.setDrawer,
    blockFacts: deps.blockFacts,
    presetService: deps.presetService,
    drawers,
    getView,
    getLayout,
    viewDeps: deps,
  });
}

/** Creates the layout rail. */
export function createLayoutRail(
  deps: LayoutViewDeps,
  drawers: Record<string, DrawerKind>,
  getView: () => WorkbenchViewState,
  getLayout: () => string,
  getToolPopped: () => boolean,
): LayoutRailService {
  return new LayoutRailService({
    server: deps.server,
    setRail: deps.setRail,
    drawers,
    viewDeps: deps,
    getView,
    getLayout,
    getToolPopped,
  });
}
