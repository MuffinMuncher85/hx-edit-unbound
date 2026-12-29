// Layout and view state: the three Workbench layouts, the stage scene, the rail, drawers, lower-half tools, full
// views, the header/mini view models and the app menu. It owns the page geometry, not any domain data.

import {
  workbenchLayoutOf,
  workbenchPlaces,
  workbenchPaths,
  workbenchSwitchSide,
  workbenchView,
  workbenchSizes,
} from "../../../domain/workbench";
import type { ChainPath } from "../../../domain/workbench/chain/chain";
import type { WorkbenchViewState } from "../../../domain/workbench/chain/layout";
import type { Block } from "../../../shared/types/preset";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import { ICON, RAIL_ICON, TOOL_WAIT_MS, layoutThumb } from "./LayoutViewAssets";
import { LayoutStageService } from "./LayoutStageService";
import { LayoutDrawerService } from "./LayoutDrawerService";
import { LayoutRailService } from "./LayoutRailService";
import {
  buildAppMenu,
  buildGearClass,
  buildMiniModel,
  buildStagePictures,
  buildStageSizes,
  buildToolCard,
  buildViewHeaderAction,
  createLayoutDrawers,
  createLayoutThings,
} from "./LayoutViewModels";
import type { DrawerKind, LayoutSize, LayoutViewDeps, ThingInfo } from "./LayoutViewTypes";

export type { DrawerKind, LayoutSize, LayoutViewDeps } from "./LayoutViewTypes";

const OLD_PAGES = new Set<string>();

export class LayoutViewService {
  layout = "workbench";
  view: WorkbenchViewState = { drawer: "", half: "", full: "" };
  menuOpen = false;
  private layoutAsked: { name: string; at: number } | null = null;
  private sideAuto = false;
  private shownTool = "";
  private shownFrame = "";
  private shownMini = "";
  private toolShown = "";
  private toolAskedAt = 0;
  private toolPlaced = "";
  private toolPopped = false;
  private toolWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private toolUp = false;
  private overlayOpen = false;
  private readonly drawers: Record<string, DrawerKind>;
  private readonly things: Record<string, ThingInfo>;
  private readonly stage: LayoutStageService;
  private readonly drawerService: LayoutDrawerService;
  private readonly railService: LayoutRailService;

  constructor(private readonly deps: LayoutViewDeps) {
    this.drawers = createLayoutDrawers(this.deps);
    this.things = createLayoutThings(this.deps);
    this.stage = new LayoutStageService({
      server: deps.server,
      dispatch: deps.dispatch,
      ask: deps.ask,
      blockFacts: deps.blockFacts,
      chainService: deps.chainService,
      lookService: deps.lookService,
      getLayout: () => this.layout,
    });
    this.drawerService = new LayoutDrawerService({
      server: deps.server,
      dispatch: deps.dispatch,
      blockFacts: deps.blockFacts,
      presetService: deps.presetService,
      drawers: this.drawers,
      getView: () => this.view,
      getLayout: () => this.layout,
      viewDeps: deps,
    });
    this.railService = new LayoutRailService({
      server: deps.server,
      dispatch: deps.dispatch,
      drawers: this.drawers,
      viewDeps: deps,
      getView: () => this.view,
      getLayout: () => this.layout,
      getToolPopped: () => this.toolPopped,
    });
  }

  get toolShownName(): string {
    return this.toolShown;
  }
  get tonePopped(): boolean {
    return this.toolPopped;
  }
  get isMenuOpen(): boolean {
    return this.menuOpen;
  }

  icon(name: string): string {
    return ICON[name as keyof typeof ICON] || "";
  }
  railIcon(name: string): string {
    return RAIL_ICON[name] || "";
  }
  thingSub(name: string): string {
    return this.things[name]?.sub || "";
  }
  canExpand(name: string): boolean {
    return (this.things[name]?.ready ?? true) && workbenchSizes(this.layout)[name]?.includes("full") === true;
  }
  drawerKind(name: string): DrawerKind | undefined {
    return this.drawers[name];
  }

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
    this.railService.invalidateRail();
    this.drawerService.invalidateDrawer();
    this.shownFrame = "";
    this.deps.chainService.invalidate();
    const switched = workbenchSwitchSide(this.view, from, this.layout, this.sideAuto);
    this.sideAuto = switched.auto;
    this.commitView(switched.view, true);
  }

  applyServerLayout(name: string): void {
    const asked = this.layoutAsked;
    if (asked && Date.now() - asked.at < 2000 && name !== asked.name) return;
    this.setLayout(name, false);
  }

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

  commitView(next: WorkbenchViewState, relaid?: boolean): void {
    const before = this.view;
    this.view = next;
    if (this.view.drawer !== before.drawer) {
      this.drawerService.clearDrawer();
      this.deps.presetService.clearDrawerQuery();
    }
    if (
      !relaid &&
      ["drawer", "half", "full"].every(
        (size) => this.view[size as keyof WorkbenchViewState] === before[size as keyof WorkbenchViewState],
      )
    )
      return;
    this.railService.invalidateRail();
    this.syncFrames();
    this.drawRail();
    this.drawDrawer();
    const state = this.deps.server.state;
    if (this.deps.server.catalog && state && !this.view.full) {
      this.deps.chainService.publish(true);
      this.deps.inspectorService.publish();
    }
    if (this.deps.server.catalog && state && !this.view.full && this.layout === "stage")
      this.deps.chainService.publish(true);
    this.syncStage();
    this.syncTool();
    this.deps.levelsService.sync();
    if ([this.view.half, this.view.full].includes("look") && ![before.half, before.full].includes("look"))
      this.floorAsk("refresh");
    this.deps.presetService.letLookGo();
  }

  openMenu(): void {
    this.deps.presetService.closePresets();
    this.menuOpen = true;
    this.deps.dispatch({ type: "app-menu", menu: buildAppMenu(this.deps, this.layout, (kind) => layoutThumb(kind)) });
    this.syncTool();
  }

  closeMenu(): void {
    this.menuOpen = false;
    this.deps.dispatch({ type: "app-menu", menu: null });
    this.syncTool();
  }

  toggleMenu(): void {
    if (this.menuOpen) this.closeMenu();
    else this.openMenu();
  }

  setDrawerQuery(text: string): void {
    this.drawerService.setDrawerQuery(text);
  }

  toggleDrawerChip(group: string): void {
    this.drawerService.toggleDrawerChip(group);
  }

  invalidateDrawer(): void {
    this.drawerService.invalidateDrawer();
  }

  clearToolShown(): void {
    this.toolShown = "";
  }

  stageSizes(paths: ChainPath[]): LayoutSize {
    return buildStageSizes(paths, this.deps.measureBoard());
  }

  gearClass(block: Block): string[] {
    return buildGearClass(this.deps, block);
  }

  stagePictures(block: Block): string[] {
    return buildStagePictures(this.deps, block);
  }

  stageScene(): string | null {
    return this.stage.stageScene();
  }

  scenePinned(): boolean {
    return this.stage.scenePinned();
  }

  stageKey(): unknown[] {
    return this.stage.stageKey();
  }

  syncStage(): void {
    this.stage.syncStage();
  }

  miniRows(): Array<{ dsp: number; blocks: Block[] }> {
    const state = this.deps.server.state;
    if (!state) return [];
    return workbenchPathsFor(this.deps, state).map((path) => ({ dsp: path.dsp, blocks: rowBlocks(path) }));
  }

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

  dispatchTool(half: string | null | undefined): void {
    const data = half ? buildToolCard(this.deps, this.things, this.layout, half) : null;
    const key = data ? JSON.stringify([data.half, data.canExpand, data.look]) : "";
    if (key === this.shownTool) return;
    this.shownTool = key;
    this.deps.dispatch({ type: "ui", patch: { tool: data } });
  }

  dispatchViewHeader(full: string | null | undefined, sub?: string): void {
    const action = buildViewHeaderAction(this.things, this.layout, full, sub);
    if (action) this.deps.dispatch(action);
  }

  syncFrames(): void {
    const places = workbenchPlaces(this.layout, this.view);
    this.deps.dispatch({
      type: "ui",
      patch: {
        view: {
          layout: this.layout,
          full: places.full,
          half: places.half,
          drawer: places.drawer,
          rail: places.rail,
          sidebar: places.sidebar,
        },
      },
    });
    this.dispatchTool(places.half);
    const key = JSON.stringify([places.full, places.half]);
    if (key === this.shownFrame) return;
    this.shownFrame = key;
    if (!places.full) this.dispatchViewHeader(null);
    if (places.full) {
      this.dispatchViewHeader(places.full);
      this.shownMini = "";
      this.publishMini();
      if (places.full === "presets") this.deps.presetService.drawPresetGrid();
      if (places.full === "look") {
        this.deps.lookService.resetShown();
        this.deps.lookService.publish();
      }
      if (places.full === "level") this.deps.levelsService.viewChanged();
      if (places.full === "library") this.deps.libraryService.publish();
      if (places.full === "tone") {
        this.deps.toneService.publish();
        this.deps.ask("tone", { do: "status" });
      }
    } else if (places.half) {
      if (places.half === "look") {
        this.deps.lookService.resetShown();
        this.deps.lookService.publish();
      }
      if (places.half === "level") this.deps.levelsService.viewChanged();
    }
  }

  drawRail(): void {
    this.railService.drawRail();
  }

  drawDrawer(): void {
    this.drawerService.drawDrawer();
  }

  toolArrived(): void {
    this.toolUp = true;
    if (this.toolWaitTimer) clearTimeout(this.toolWaitTimer);
    this.deps.dispatch({ type: "ui", patch: { toneOpenError: null } });
  }

  toolFailed(text: string): void {
    this.send2page("tone-failed", text);
  }

  toolPresentation(mode: string | undefined): void {
    if (!this.toolShown) return;
    const out = mode === "floating";
    if (out === this.toolPopped) return;
    this.toolPopped = out;
    this.railService.invalidateRail();
    if (out && this.view.full === this.toolShown) this.setView("back");
    else if (!out && this.view.full !== this.toolShown) this.setView("open", this.toolShown);
    this.drawRail();
  }

  toolClosed(): void {
    const was = this.toolShown;
    if (was === "tone") this.toneGone();
    this.toolShown = "";
    this.toolPopped = false;
    this.railService.invalidateRail();
    this.drawRail();
    if (Date.now() - this.toolAskedAt < 2500) {
      this.syncTool();
      return;
    }
    if (was) this.setView("close", was);
  }

  toneGone(): void {
    this.deps.server.toneTray = null;
    this.deps.toneService.resetShown();
    if (this.deps.server.state && this.deps.server.catalog) this.deps.chainService.publish();
  }

  syncTool(): void {
    const want = this.view.full || this.view.half;
    const name = this.deps.server.visible && OLD_PAGES.has(want) ? want : "";
    if (!name) {
      if (!this.toolShown || this.toolPopped) return;
      if (this.toolShown === "tone") this.toneGone();
      this.toolShown = "";
      this.deps.ask("toolClose");
      return;
    }
    const rect = this.deps.frameRect();
    const key = JSON.stringify(rect);
    if (this.toolShown && this.toolShown !== name && this.toolPopped) {
      this.toolPopped = false;
      this.railService.invalidateRail();
      this.drawRail();
    }
    if (this.toolShown !== name) {
      this.toolShown = name;
      this.toolPlaced = key;
      this.toolAskedAt = Date.now();
      this.deps.ask("tool", { name, ...rect });
      this.waitForTool();
    } else if (this.toolPopped) {
      this.toolPlaced = key;
      this.toolPopped = false;
      this.railService.invalidateRail();
      this.drawRail();
      this.deps.ask("toolDock", rect);
    } else {
      const hide = this.topMenuOpen();
      const place = hide ? { ...rect, hide: true } : rect;
      const placed = JSON.stringify(place);
      if (placed !== this.toolPlaced) {
        this.toolPlaced = placed;
        this.deps.ask("toolPlace", place);
      }
    }
  }

  retryTone(): void {
    this.deps.dispatch({ type: "ui", patch: { toneOpenError: null } });
    const name = this.toolShown;
    this.toolShown = "";
    if (name) this.syncTool();
  }

  chainBackTone(): void {
    if (this.toolPopped) this.deps.ask("toolFront");
    else this.setView("rail", "tone");
  }

  setOverlayOpen(open: boolean): void {
    this.overlayOpen = !!open;
    if (this.toolShown && !this.toolPopped) this.syncTool();
  }

  toggleScenePin(): void {
    this.stage.toggleScenePin();
  }

  private topMenuOpen(): boolean {
    return this.deps.presetService.presetListOpen || this.menuOpen || this.overlayOpen;
  }

  private floorAsk(doing: string, more: Record<string, unknown> = {}): void {
    this.deps.ask("floor", { do: doing, ...more });
  }

  private waitForTool(): void {
    this.toolUp = false;
    if (this.toolWaitTimer) clearTimeout(this.toolWaitTimer);
    this.toolWaitTimer = setTimeout(() => {
      if (this.toolUp || !this.toolShown || this.view.full !== this.toolShown) return;
      this.send2page("tone-not-open");
    }, TOOL_WAIT_MS);
  }

  private send2page(why: string, said?: string): void {
    if (this.toolWaitTimer) clearTimeout(this.toolWaitTimer);
    this.deps.dispatch({
      type: "ui",
      patch: { toneOpenError: said || "HX Edit had no place to open it. Pick a block in the chain, then try again." },
    });
    if (!said) this.deps.ask("toolClose", { why });
  }
}

function levelsIn(view: WorkbenchViewState): boolean {
  return view.full === "level" || (!view.full && view.half === "level");
}

function workbenchPathsFor(deps: LayoutViewDeps, state: NonNullable<ServerSnapshot["state"]>): ChainPath[] {
  return workbenchPaths(
    deps.chainService.shownBlocks(),
    (deps.server.catalog || {}) as never,
    state.topology as unknown[],
  );
}

function rowBlocks(path: ChainPath): Block[] {
  const blocks: Block[] = [];
  for (let k = 0; k < 8; k++) blocks.push(...([path.a?.[k], path.b?.[k]].filter(Boolean) as Block[]));
  return blocks;
}
