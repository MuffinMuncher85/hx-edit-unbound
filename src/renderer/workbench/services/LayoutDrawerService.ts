// The rail's drawer: its query/chip state and the drawer view model it publishes.

import { workbenchPlaces } from "../../../domain/workbench";
import type { WorkbenchViewState } from "../../../domain/workbench/chain/layout";
import type { BlockFactsService } from "./BlockFactsService";
import type { PresetNavigationService } from "./PresetNavigationService";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import { buildDrawerModel } from "./LayoutViewModels";
import type { DrawerKind, LayoutViewDeps } from "./LayoutViewTypes";
import type { DrawerModel } from "../models";

export interface LayoutDrawerDeps {
  server: ServerSnapshot;
  setDrawer: (drawer: DrawerModel | null) => void;
  blockFacts: BlockFactsService;
  presetService: PresetNavigationService;
  drawers: Record<string, DrawerKind>;
  getView: () => WorkbenchViewState;
  getLayout: () => string;
  viewDeps: LayoutViewDeps;
}

export class LayoutDrawerService {
  private capKind = "";
  private capQuery = "";
  private capQueryText = "";
  private shownDrawer = "";

  /** Initializes the LayoutDrawerService instance and its dependencies. */
  constructor(private readonly deps: LayoutDrawerDeps) {}

  /** Clears the drawer. */
  clearDrawer(): void {
    this.capKind = "";
    this.capQuery = "";
    this.capQueryText = "";
    this.shownDrawer = "";
  }

  /** Implements the `invalidateDrawer` helper in the layout drawer service module. */
  invalidateDrawer(): void {
    this.shownDrawer = "";
  }

  /** Sets the drawer query. */
  setDrawerQuery(text: string): void {
    this.capQueryText = String(text || "");
    this.capQuery = this.capQueryText.trim().toLowerCase();
    this.drawDrawer();
  }

  /** Toggles the drawer chip. */
  toggleDrawerChip(group: string): void {
    this.capKind = this.capKind === group && group ? "" : group;
    this.drawDrawer();
  }

  /** Implements the `drawDrawer` helper in the layout drawer service module. */
  drawDrawer(): void {
    const { server, drawers } = this.deps;
    const drawer = workbenchPlaces(this.deps.getLayout(), this.deps.getView()).drawer;
    const kind = drawers[drawer];
    if (drawer === "presets") {
      if (server.catalog && server.state) this.deps.presetService.drawPresetDrawer();
      return;
    }
    if (!kind || !server.catalog || !server.state) return;
    const all = kind
      .items()
      .filter((item) => item && Number.isInteger(item.slot))
      .slice()
      .sort((a, b) => (a.slot as number) - (b.slot as number));
    const now = this.deps.blockFacts.current();
    const inUse = now && kind.fits(now) ? now.slot : null;
    const key = JSON.stringify([
      drawer,
      all.map((item) => [item.slot, item.name, item.icon, item.gear, item.variant, item.storage]),
      this.capKind,
      this.capQuery,
      this.capQueryText,
      inUse,
      drawer === "captures" && server.library && (server.library as { problem?: unknown }).problem,
    ]);
    if (key === this.shownDrawer) return;
    this.shownDrawer = key;
    const built = buildDrawerModel(this.deps.viewDeps, {
      drawer,
      kind,
      all,
      inUse,
      capKind: this.capKind,
      capQuery: this.capQuery,
      capQueryText: this.capQueryText,
    });
    this.capKind = built.capKind;
    this.deps.setDrawer(built.data as unknown as DrawerModel);
  }
}
