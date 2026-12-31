// The layout/view state machine: layout switches, full/half/drawer view changes and their publication.

import { workbenchLayoutOf, workbenchSwitchSide, workbenchView } from "../../../domain/workbench";
import type { WorkbenchViewState } from "../../../domain/workbench/chain/layout";
import type { LayoutViewDeps } from "./LayoutViewTypes";

export interface LayoutNavigationHost {
  invalidateRail(): void;
  invalidateDrawer(): void;
  clearDrawer(): void;
  resetFrames(): void;
  syncFrames(): void;
  syncStage(): void;
  syncTool(): void;
  drawRail(): void;
  drawDrawer(): void;
}

export class LayoutNavigationService {
  layout = "workbench";
  view: WorkbenchViewState = { drawer: "", half: "", full: "" };
  private layoutAsked: { name: string; at: number } | null = null;
  private sideAuto = false;

  /** Initializes the LayoutNavigationService instance and its dependencies. */
  constructor(
    private readonly deps: LayoutViewDeps,
    private readonly host: LayoutNavigationHost,
  ) {}

  /** Sets the layout. */
  setLayout(name: string, mine?: boolean): void {
    const next = workbenchLayoutOf(name);
    if (mine) {
      this.layoutAsked = { name: next, at: Date.now() };
      this.deps.ask("layout", next);
    }
    if (next === this.layout) return;
    const from = this.layout;
    this.layout = next;
    this.deps.inspectorService.clearBlockPickerIfClassicPlus();
    this.host.invalidateRail();
    this.host.invalidateDrawer();
    this.host.resetFrames();
    this.deps.chainService.invalidate();
    const switched = workbenchSwitchSide(this.view, from, this.layout, this.sideAuto);
    this.sideAuto = switched.auto;
    this.commitView(switched.view, true);
  }

  /** Applies the server layout. */
  applyServerLayout(name: string): void {
    const asked = this.layoutAsked;
    if (asked && Date.now() - asked.at < 2000 && name !== asked.name) return;
    this.setLayout(name, false);
  }

  /** Sets the view. */
  setView(action: string, name?: string): void {
    const next = workbenchView(this.view, action, name || "", this.layout);
    if (this.layout === "classicplus" && next.drawer !== this.view.drawer) this.sideAuto = false;
    if (levelsIn(this.view) && !levelsIn(next) && this.deps.levelsService.running()) {
      void this.deps.levelsService.confirmLeave().then((ok) => {
        if (ok) this.commitView(next);
      });
      return;
    }
    this.commitView(next);
  }

  /** Commits the view. */
  commitView(next: WorkbenchViewState, relaid?: boolean): void {
    const before = this.view;
    this.view = next;
    if (this.view.drawer !== before.drawer) {
      this.host.clearDrawer();
      this.deps.presetService.clearDrawerQuery();
    }
    if (
      !relaid &&
      ["drawer", "half", "full"].every(
        (size) => this.view[size as keyof WorkbenchViewState] === before[size as keyof WorkbenchViewState],
      )
    )
      return;
    this.host.invalidateRail();
    this.host.syncFrames();
    this.host.drawRail();
    this.host.drawDrawer();
    const state = this.deps.server.state;
    if (this.deps.server.catalog && state && !this.view.full) {
      this.deps.chainService.publish(true);
      this.deps.inspectorService.publish();
    }
    if (this.deps.server.catalog && state && !this.view.full && this.layout === "stage")
      this.deps.chainService.publish(true);
    this.host.syncStage();
    this.host.syncTool();
    this.deps.levelsService.sync();
    if ([this.view.half, this.view.full].includes("look") && ![before.half, before.full].includes("look"))
      this.deps.ask("floor", { do: "refresh" });
    this.deps.presetService.letLookGo();
  }
}

/** Implements the `levelsIn` helper in the layout navigation service module. */
function levelsIn(view: WorkbenchViewState): boolean {
  return view.full === "level" || (!view.full && view.half === "level");
}
