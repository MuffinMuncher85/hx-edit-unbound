// The layout frame publication: view places, mini rows, the header and each full/half view's refresh.

import { workbenchPaths, workbenchPlaces } from "../../../domain/workbench";
import type { ChainPath } from "../../../domain/workbench/chain/chain";
import type { WorkbenchViewState } from "../../../domain/workbench/chain/layout";
import type { Block } from "../../../shared/types/preset";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import { buildMiniModel, buildViewHeaderAction } from "./LayoutViewBuilders";
import type { LayoutToolService } from "./LayoutToolService";
import type { LayoutViewDeps, ThingInfo } from "./LayoutViewTypes";

export interface LayoutFrameHost {
  layout: string;
  view: WorkbenchViewState;
}

/** Implements the `workbenchPathsFor` helper in the layout frame service module. */
function workbenchPathsFor(deps: LayoutViewDeps, state: NonNullable<ServerSnapshot["state"]>): ChainPath[] {
  return workbenchPaths(
    deps.chainService.shownBlocks(),
    (deps.server.catalog || {}) as never,
    state.topology as unknown[],
  );
}

/** Implements the `rowBlocks` helper in the layout frame service module. */
function rowBlocks(path: ChainPath): Block[] {
  const blocks: Block[] = [];
  for (let k = 0; k < 8; k++) blocks.push(...([path.a?.[k], path.b?.[k]].filter(Boolean) as Block[]));
  return blocks;
}

export class LayoutFrameService {
  private shownFrame = "";
  private shownMini = "";

  /** Initializes the LayoutFrameService instance and its dependencies. */
  constructor(
    private readonly deps: LayoutViewDeps,
    private readonly things: Record<string, ThingInfo>,
    private readonly host: LayoutFrameHost,
    private readonly tool: LayoutToolService,
  ) {}

  /** Implements the `reset` operation. */
  reset(): void {
    this.shownFrame = "";
  }

  /** Implements the `miniRows` helper in the layout frame service module. */
  miniRows(): Array<{ dsp: number; blocks: Block[] }> {
    const state = this.deps.server.state;
    if (!state) return [];
    return workbenchPathsFor(this.deps, state).map((path) => ({ dsp: path.dsp, blocks: rowBlocks(path) }));
  }

  /** Publishes the mini. */
  publishMini(): void {
    const state = this.deps.server.state;
    if (!this.deps.server.catalog || !state) return;
    const now = this.deps.blockFacts.current();
    const aim = this.deps.toneService.toneTarget();
    const built = buildMiniModel(this.deps, { now, aim, rows: this.miniRows() });
    if (built.key === this.shownMini) return;
    this.shownMini = built.key;
    this.deps.dispatch({ type: "ui", patch: { mini: built.model } });
  }

  /** Implements the `dispatchViewHeader` helper in the layout frame service module. */
  dispatchViewHeader(full: string | null | undefined, sub?: string): void {
    const action = buildViewHeaderAction(this.things, this.host.layout, full, sub);
    if (action) this.deps.dispatch(action);
  }

  /** Synchronizes the frames. */
  syncFrames(): void {
    const places = workbenchPlaces(this.host.layout, this.host.view);
    this.deps.dispatch({
      type: "ui",
      patch: {
        view: {
          layout: this.host.layout,
          full: places.full,
          half: places.half,
          drawer: places.drawer,
          rail: places.rail,
          sidebar: places.sidebar,
        },
      },
    });
    this.tool.dispatchTool(places.half);
    const key = JSON.stringify([places.full, places.half]);
    if (key === this.shownFrame) return;
    this.shownFrame = key;
    if (!places.full) this.dispatchViewHeader(null);
    if (places.full) this.showFull(places.full);
    else if (places.half) this.showHalf(places.half);
  }

  /** Shows the full. */
  private showFull(full: string): void {
    this.dispatchViewHeader(full);
    this.shownMini = "";
    this.publishMini();
    if (full === "presets") this.deps.presetService.drawPresetGrid();
    if (full === "look") this.showLook();
    if (full === "level") this.deps.levelsService.viewChanged();
    if (full === "library") this.deps.libraryService.publish();
    if (full === "tone") {
      this.deps.toneService.publish();
      this.deps.ask("tone", { do: "status" });
    }
  }

  /** Shows the half. */
  private showHalf(half: string): void {
    if (half === "look") this.showLook();
    if (half === "level") this.deps.levelsService.viewChanged();
  }

  /** Shows the look. */
  private showLook(): void {
    this.deps.lookService.resetShown();
    this.deps.lookService.publish();
  }
}
