// Layout and view state: the three Workbench layouts, the stage scene, the rail, drawers, lower-half tools, full
// views, the header/mini view models and the app menu. It owns the page geometry, not any domain data.

import { workbenchSizes } from "../../../domain/workbench";
import type { ChainPath } from "../../../domain/workbench/chain/chain";
import type { WorkbenchViewState } from "../../../domain/workbench/chain/layout";
import type { Block } from "../../../shared/types/preset";
import { ICON, RAIL_ICON, layoutThumb } from "./LayoutViewAssets";
import type { LayoutDrawerService } from "./LayoutDrawerService";
import { LayoutFrameService } from "./LayoutFrameService";
import { LayoutNavigationService } from "./LayoutNavigationService";
import type { LayoutRailService } from "./LayoutRailService";
import type { LayoutStageService } from "./LayoutStageService";
import { LayoutToolService } from "./LayoutToolService";
import {
  buildAppMenu,
  buildGearClass,
  buildStagePictures,
  buildStageSizes,
  createLayoutDrawers,
  createLayoutThings,
} from "./LayoutViewModels";
import type { DrawerKind, LayoutSize, LayoutViewDeps, ThingInfo } from "./LayoutViewTypes";
import { createLayoutDrawer, createLayoutRail, createLayoutStage } from "./LayoutViewWiring";

export type { DrawerKind, LayoutSize, LayoutViewDeps } from "./LayoutViewTypes";

export class LayoutViewService {
  menuOpen = false;
  private readonly drawers: Record<string, DrawerKind>;
  private readonly things: Record<string, ThingInfo>;
  private readonly stage: LayoutStageService;
  private readonly drawerService: LayoutDrawerService;
  private readonly railService: LayoutRailService;
  private readonly tool: LayoutToolService;
  private readonly frame: LayoutFrameService;
  private readonly navigation: LayoutNavigationService;

  constructor(private readonly deps: LayoutViewDeps) {
    this.drawers = createLayoutDrawers(this.deps);
    this.things = createLayoutThings(this.deps);
    this.stage = createLayoutStage(this.deps, () => this.layout);
    this.drawerService = createLayoutDrawer(
      this.deps,
      this.drawers,
      () => this.view,
      () => this.layout,
    );
    this.tool = new LayoutToolService(this.deps, this.things, this);
    this.railService = createLayoutRail(
      this.deps,
      this.drawers,
      () => this.view,
      () => this.layout,
      () => this.tool.tonePopped,
    );
    this.frame = new LayoutFrameService(this.deps, this.things, this, this.tool);
    this.navigation = new LayoutNavigationService(this.deps, this);
  }

  get layout(): string {
    return this.navigation.layout;
  }
  get view(): WorkbenchViewState {
    return this.navigation.view;
  }
  get toolShownName(): string {
    return this.tool.toolShownName;
  }
  get tonePopped(): boolean {
    return this.tool.tonePopped;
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
    this.navigation.setLayout(name, mine);
  }

  applyServerLayout(name: string): void {
    this.navigation.applyServerLayout(name);
  }

  setView(action: string, name?: string): void {
    this.navigation.setView(action, name);
  }

  commitView(next: WorkbenchViewState, relaid?: boolean): void {
    this.navigation.commitView(next, relaid);
  }

  openMenu(): void {
    this.deps.presetService.closePresets();
    this.menuOpen = true;
    this.deps.dispatch({ type: "app-menu", menu: buildAppMenu(this.deps, this.layout, (kind) => layoutThumb(kind)) });
    this.tool.syncTool();
  }

  closeMenu(): void {
    this.menuOpen = false;
    this.deps.dispatch({ type: "app-menu", menu: null });
    this.tool.syncTool();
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

  invalidateRail(): void {
    this.railService.invalidateRail();
  }

  clearDrawer(): void {
    this.drawerService.clearDrawer();
  }

  resetFrames(): void {
    this.frame.reset();
  }

  clearToolShown(): void {
    this.tool.clearToolShown();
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
    return this.frame.miniRows();
  }

  publishMini(): void {
    this.frame.publishMini();
  }

  dispatchTool(half: string | null | undefined): void {
    this.tool.dispatchTool(half);
  }

  dispatchViewHeader(full: string | null | undefined, sub?: string): void {
    this.frame.dispatchViewHeader(full, sub);
  }

  syncFrames(): void {
    this.frame.syncFrames();
  }

  drawRail(): void {
    this.railService.drawRail();
  }

  drawDrawer(): void {
    this.drawerService.drawDrawer();
  }

  toolArrived(): void {
    this.tool.toolArrived();
  }

  toolFailed(text: string): void {
    this.tool.toolFailed(text);
  }

  toolPresentation(mode: string | undefined): void {
    this.tool.toolPresentation(mode);
  }

  toolClosed(): void {
    this.tool.toolClosed();
  }

  toneGone(): void {
    this.tool.toneGone();
  }

  syncTool(): void {
    this.tool.syncTool();
  }

  retryTone(): void {
    this.tool.retryTone();
  }

  chainBackTone(): void {
    this.tool.chainBackTone();
  }

  setOverlayOpen(open: boolean): void {
    this.tool.setOverlayOpen(open);
  }

  toggleScenePin(): void {
    this.stage.toggleScenePin();
  }
}
