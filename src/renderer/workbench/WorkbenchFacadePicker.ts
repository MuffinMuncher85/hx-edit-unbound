// The Workbench's local block pick: the block lights up in the chain at once while HX Edit's own selection follows.

import { WORKBENCH_PICK_HOLD_MS, sameBlock, workbenchPick } from "../../domain/workbench";
import type { Block } from "../../shared/types/preset";
import type { ChainService } from "./services/ChainService";
import type { InspectorService } from "./services/InspectorService";
import type { LayoutViewService } from "./services/LayoutViewService";
import type { WorkbenchPickState } from "./WorkbenchFacadeTypes";
import { createServerReader } from "./store/workbenchStore";
import type { WorkbenchStoreApi } from "./store/types";

export interface BlockPickerDeps {
  store: WorkbenchStoreApi;
  inspectorService: InspectorService;
  chainService: ChainService;
  layoutService: LayoutViewService;
  ask: (name: string, value?: unknown) => void;
  render: () => void;
}

export interface BlockPicker {
  pick: WorkbenchPickState;
  pickBlock: (block: Block, added?: boolean) => void;
}

/** Implements the `settlePicker` helper in the workbench facade picker module. */
function settlePicker(block: Block, added: boolean | undefined, inspectorService: InspectorService): void {
  const ipick = inspectorService.picking;
  if (ipick && ipick.empty && added && ipick.adding) inspectorService.noteAddedPick(block);
  else if (ipick && ipick.empty) inspectorService.clearEmptyPicker();
}

/** Implements the `markLocalPick` helper in the workbench facade picker module. */
function markLocalPick(
  pick: WorkbenchPickState,
  store: WorkbenchStoreApi,
  block: Block,
  armTimer: (ms: number) => void,
): void {
  const server = store.getState().server;
  if (!server.state) return;
  if (!server.state.blocks.some((b) => sameBlock(b, block)) || sameBlock(server.state.selected, block)) return;
  if (!pick.localPick)
    pick.hxShown = { selected: server.state.selected, values: server.state.values, assign: server.state.assign };
  pick.localPick = workbenchPick(block, pick.localPick, pick.hxSelected, Date.now());
  store.getState().applyOptimisticPick(block);
  armTimer(WORKBENCH_PICK_HOLD_MS + 100);
}

/** Publishes the pick. */
function publishPick(deps: BlockPickerDeps): void {
  const server = createServerReader(deps.store);
  const { inspectorService, chainService, layoutService } = deps;
  if (layoutService.view.half === "level" && !layoutService.view.full) {
    layoutService.setView("select");
    return;
  }
  if (server.catalog && server.state && !layoutService.view.full) {
    if (layoutService.layout === "stage") {
      inspectorService.publish();
      chainService.publish();
    } else {
      chainService.publish();
      inspectorService.publish();
    }
    return;
  }
  if (server.catalog && server.state && layoutService.view.full) layoutService.publishMini();
}

// A block picked in the chain: HX Edit selects it (its own click on the chain); Levels in the lower half gives way to
// the block's panel, Floor look stays. A "+" open for a new block ends, as its Cancel would (Nick, 2026-11-25: a
// click on another block did nothing useful until Cancel), in every layout; another "+" moves the add there instead
// (openPlacePicker).
// The block is the picked one here at once (localPick, workbenchPicked): lit in the chain, its panel drawn from its
// model, its controls dimmed until HX Edit's reading brings their values; HX Edit's own selection follows.
export function createBlockPicker(deps: BlockPickerDeps): BlockPicker {
  const { store, inspectorService, ask, render } = deps;
  const pick: WorkbenchPickState = { localPick: null, hxSelected: null, hxShown: null };
  let pickTimer: ReturnType<typeof setTimeout> | null = null;
  /** Implements the `armTimer` helper in the workbench facade picker module. */
  const armTimer = (ms: number): void => {
    if (pickTimer) clearTimeout(pickTimer);
    pickTimer = setTimeout(() => {
      if (!pick.localPick || Date.now() <= pick.localPick.until || !store.getState().server.state) return;
      pick.localPick = null;
      if (pick.hxShown) store.getState().restoreOptimisticPick(pick.hxShown);
      render();
    }, ms);
  };
  /** Picks the block. */
  const pickBlock = (block: Block, added?: boolean): void => {
    // (added: the block just added, picked once HX Edit has it: its "Adding ..." card stays until it shows; settleAdding)
    settlePicker(block, added, inspectorService);
    markLocalPick(pick, store, block, armTimer);
    ask("select", { dsp: block.dsp, id: block.id });
    inspectorService.settleAdding();
    publishPick(deps);
  };
  return { pick, pickBlock };
}
