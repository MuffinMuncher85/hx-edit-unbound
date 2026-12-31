// The rail: its model cache and dispatch.

import type { WorkbenchViewState } from "../../../domain/workbench/chain/layout";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import { buildRailModel } from "./LayoutViewModels";
import type { DrawerKind, LayoutViewDeps } from "./LayoutViewTypes";
import type { RailModel } from "../models";

export interface LayoutRailDeps {
  server: ServerSnapshot;
  setRail: (rail: RailModel | null) => void;
  drawers: Record<string, DrawerKind>;
  viewDeps: LayoutViewDeps;
  getView: () => WorkbenchViewState;
  getLayout: () => string;
  getToolPopped: () => boolean;
}

export class LayoutRailService {
  private shownRail = "";

  /** Initializes the LayoutRailService instance and its dependencies. */
  constructor(private readonly deps: LayoutRailDeps) {}

  /** Implements the `invalidateRail` helper in the layout rail service module. */
  invalidateRail(): void {
    this.shownRail = "";
  }

  /** Implements the `drawRail` helper in the layout rail service module. */
  drawRail(): void {
    const view = this.deps.getView();
    const layout = this.deps.getLayout();
    const toolPopped = this.deps.getToolPopped();
    const key = JSON.stringify([view, !!this.deps.server.options.level, layout, toolPopped]);
    if (key === this.shownRail) return;
    this.shownRail = key;
    this.deps.setRail(
      buildRailModel(this.deps.viewDeps, {
        layout,
        view,
        toolPopped,
        drawers: this.deps.drawers,
      }) as unknown as RailModel,
    );
  }
}
