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
import type { AppMenuModel } from "../models";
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

  /** Initializes the LayoutViewService instance and its dependencies. */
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

  /** Returns the layout value. */
  get layout(): string {
    return this.navigation.layout;
  }
  /** Returns the view value. */
  get view(): WorkbenchViewState {
    return this.navigation.view;
  }
  /** Returns the tool shown name value. */
  get toolShownName(): string {
    return this.tool.toolShownName;
  }
  /** Returns the tone popped value. */
  get tonePopped(): boolean {
    return this.tool.tonePopped;
  }
  /** Returns the is menu open value. */
  get isMenuOpen(): boolean {
    return this.menuOpen;
  }

  /** Implements the `icon` helper in the layout view service module. */
  icon(name: string): string {
    return ICON[name as keyof typeof ICON] || "";
  }
  /** Implements the `railIcon` helper in the layout view service module. */
  railIcon(name: string): string {
    return RAIL_ICON[name] || "";
  }
  /** Implements the `thingSub` helper in the layout view service module. */
  thingSub(name: string): string {
    return this.things[name]?.sub || "";
  }
  /** Checks the `canExpand` condition. */
  canExpand(name: string): boolean {
    return (this.things[name]?.ready ?? true) && workbenchSizes(this.layout)[name]?.includes("full") === true;
  }
  /** Implements the `drawerKind` helper in the layout view service module. */
  drawerKind(name: string): DrawerKind | undefined {
    return this.drawers[name];
  }

  /** Sets the layout. */
  setLayout(name: string, mine?: boolean): void {
    this.navigation.setLayout(name, mine);
  }

  /** Applies the server layout. */
  applyServerLayout(name: string): void {
    this.navigation.applyServerLayout(name);
  }

  /** Sets the view. */
  setView(action: string, name?: string): void {
    this.navigation.setView(action, name);
  }

  /** Commits the view. */
  commitView(next: WorkbenchViewState, relaid?: boolean): void {
    this.navigation.commitView(next, relaid);
  }

  /** Opens the menu. */
  openMenu(): void {
    this.deps.presetService.closePresets();
    this.menuOpen = true;
    this.deps.setAppMenu(buildAppMenu(this.deps, this.layout, (kind) => layoutThumb(kind)) as unknown as AppMenuModel);
    this.tool.syncTool();
  }

  /** Closes the menu. */
  closeMenu(): void {
    this.menuOpen = false;
    this.deps.setAppMenu(null);
    this.tool.syncTool();
  }

  /** Toggles the menu. */
  toggleMenu(): void {
    if (this.menuOpen) this.closeMenu();
    else this.openMenu();
  }

  /** Sets the drawer query. */
  setDrawerQuery(text: string): void {
    this.drawerService.setDrawerQuery(text);
  }

  /** Toggles the drawer chip. */
  toggleDrawerChip(group: string): void {
    this.drawerService.toggleDrawerChip(group);
  }

  /** Implements the `invalidateDrawer` helper in the layout view service module. */
  invalidateDrawer(): void {
    this.drawerService.invalidateDrawer();
  }

  /** Implements the `invalidateRail` helper in the layout view service module. */
  invalidateRail(): void {
    this.railService.invalidateRail();
  }

  /** Clears the drawer. */
  clearDrawer(): void {
    this.drawerService.clearDrawer();
  }

  /** Resets the frames. */
  resetFrames(): void {
    this.frame.reset();
  }

  /** Clears the tool shown. */
  clearToolShown(): void {
    this.tool.clearToolShown();
  }

  /** Implements the `stageSizes` helper in the layout view service module. */
  stageSizes(paths: ChainPath[]): LayoutSize {
    return buildStageSizes(paths, this.deps.measureBoard());
  }

  /** Implements the `gearClass` helper in the layout view service module. */
  gearClass(block: Block): string[] {
    return buildGearClass(this.deps, block);
  }

  /** Implements the `stagePictures` helper in the layout view service module. */
  stagePictures(block: Block): string[] {
    return buildStagePictures(this.deps, block);
  }

  /** Implements the `stageScene` helper in the layout view service module. */
  stageScene(): string | null {
    return this.stage.stageScene();
  }

  /** Implements the `scenePinned` helper in the layout view service module. */
  scenePinned(): boolean {
    return this.stage.scenePinned();
  }

  /** Returns the stage key. */
  stageKey(): unknown[] {
    return this.stage.stageKey();
  }

  /** Synchronizes the stage. */
  syncStage(): void {
    this.stage.syncStage();
  }

  /** Implements the `miniRows` helper in the layout view service module. */
  miniRows(): Array<{ dsp: number; blocks: Block[] }> {
    return this.frame.miniRows();
  }

  /** Publishes the mini. */
  publishMini(): void {
    this.frame.publishMini();
  }

  /** Implements the `dispatchTool` helper in the layout view service module. */
  dispatchTool(half: string | null | undefined): void {
    this.tool.dispatchTool(half);
  }

  /** Implements the `dispatchViewHeader` helper in the layout view service module. */
  dispatchViewHeader(full: string | null | undefined, sub?: string): void {
    this.frame.dispatchViewHeader(full, sub);
  }

  /** Synchronizes the frames. */
  syncFrames(): void {
    this.frame.syncFrames();
  }

  /** Implements the `drawRail` helper in the layout view service module. */
  drawRail(): void {
    this.railService.drawRail();
  }

  /** Implements the `drawDrawer` helper in the layout view service module. */
  drawDrawer(): void {
    this.drawerService.drawDrawer();
  }

  /** Implements the `toolArrived` helper in the layout view service module. */
  toolArrived(): void {
    this.tool.toolArrived();
  }

  /** Implements the `toolFailed` helper in the layout view service module. */
  toolFailed(text: string): void {
    this.tool.toolFailed(text);
  }

  /** Implements the `toolPresentation` helper in the layout view service module. */
  toolPresentation(mode: string | undefined): void {
    this.tool.toolPresentation(mode);
  }

  /** Implements the `toolClosed` helper in the layout view service module. */
  toolClosed(): void {
    this.tool.toolClosed();
  }

  /** Implements the `toneGone` helper in the layout view service module. */
  toneGone(): void {
    this.tool.toneGone();
  }

  /** Synchronizes the tool. */
  syncTool(): void {
    this.tool.syncTool();
  }

  /** Implements the `retryTone` helper in the layout view service module. */
  retryTone(): void {
    this.tool.retryTone();
  }

  /** Implements the `chainBackTone` helper in the layout view service module. */
  chainBackTone(): void {
    this.tool.chainBackTone();
  }

  /** Sets the overlay open. */
  setOverlayOpen(open: boolean): void {
    this.tool.setOverlayOpen(open);
  }

  /** Toggles the scene pin. */
  toggleScenePin(): void {
    this.stage.toggleScenePin();
  }
}
