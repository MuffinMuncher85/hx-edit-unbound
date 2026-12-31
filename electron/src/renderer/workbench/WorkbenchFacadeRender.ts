// Draws the Workbench panels and chain from the services' current state.

import type { ChainService } from "./services/ChainService";
import type { HistoryService } from "./services/HistoryService";
import type { InspectorService } from "./services/InspectorService";
import type { LayoutViewService } from "./services/LayoutViewService";
import type { LevelsService } from "./services/LevelsService";
import type { FloorLookService } from "./services/FloorLookService";
import type { LibraryService } from "./services/LibraryService";
import type { PresetNavigationService } from "./services/PresetNavigationService";
import type { ServerSnapshot } from "./services/ServerSnapshotStore";
import type { Tone3000Service } from "./services/Tone3000Service";

export interface WorkbenchRenderDeps {
  server: ServerSnapshot;
  chainService: ChainService;
  historyService: HistoryService;
  inspectorService: InspectorService;
  presetService: PresetNavigationService;
  layoutService: LayoutViewService;
  lookService: FloorLookService;
  levelsService: LevelsService;
  libraryService: LibraryService;
  toneService: Tone3000Service;
}

// The stage's chain is sized to the room its dock leaves: the dock first.
function publishPanels(deps: WorkbenchRenderDeps): void {
  const { chainService, inspectorService, presetService, layoutService } = deps;
  if (!layoutService.view.full) {
    if (layoutService.layout === "stage") {
      inspectorService.publish();
      chainService.publish();
    } else {
      chainService.publish();
      inspectorService.publish();
    }
    return;
  }
  layoutService.publishMini();
  if (layoutService.view.full === "presets") presetService.drawPresetGrid();
}

// The steps made on this preset as the Workbench saw them (workbenchOwnSteps, workbenchRedo; a redo asked for here is
// one): Undo and Redo's fallback where HX Edit's own answer cannot be read (workbenchUndoRedo).
export function renderWorkbench(deps: WorkbenchRenderDeps): void {
  const { server, historyService, inspectorService, presetService, layoutService, toneService } = deps;
  if (!server.catalog || !server.state) return;
  inspectorService.settleAdding(); // (an add's "Adding ..." card: ended once it is picked)
  historyService.update(server.state);
  presetService.drawBar();
  layoutService.drawRail();
  layoutService.drawDrawer();
  layoutService.syncStage();
  publishPanels(deps);
  deps.lookService.publish();
  deps.levelsService.publish();
  deps.libraryService.publish();
  toneService.refresh();
  // (Batch 3: nothing shows another setlist any more, the list under the name, the drawer and the view all closed or
  // back: HX Edit's list goes back to the loaded preset's setlist)
  presetService.letLookGo();
  presetService.settleLook(false);
}
