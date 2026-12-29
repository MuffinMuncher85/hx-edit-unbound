// The rail: its model cache and dispatch.

import type { WorkbenchViewState } from "../../../domain/workbench/chain/layout";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import { buildRailModel } from "./LayoutViewModels";
import type { DrawerKind, LayoutViewDeps } from "./LayoutViewTypes";

export interface LayoutRailDeps {
  server: ServerSnapshot;
  dispatch: (action: unknown) => void;
  drawers: Record<string, DrawerKind>;
  viewDeps: LayoutViewDeps;
  getView: () => WorkbenchViewState;
  getLayout: () => string;
  getToolPopped: () => boolean;
}

export class LayoutRailService {
  private shownRail = "";

  constructor(private readonly deps: LayoutRailDeps) {}

  invalidateRail(): void {
    this.shownRail = "";
  }

  drawRail(): void {
    const view = this.deps.getView();
    const layout = this.deps.getLayout();
    const toolPopped = this.deps.getToolPopped();
    const key = JSON.stringify([view, !!this.deps.server.options.level, layout, toolPopped]);
    if (key === this.shownRail) return;
    this.shownRail = key;
    this.deps.dispatch({
      type: "rail",
      rail: buildRailModel(this.deps.viewDeps, { layout, view, toolPopped, drawers: this.deps.drawers }),
    });
  }
}
