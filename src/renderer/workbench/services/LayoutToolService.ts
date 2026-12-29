// The floating tool window: HX Edit's tool pages, their dock/float state and the open wait timer.

import type { WorkbenchViewState } from "../../../domain/workbench/chain/layout";
import { TOOL_WAIT_MS } from "./LayoutViewAssets";
import { buildToolCard } from "./LayoutViewBuilders";
import type { LayoutViewDeps, ThingInfo } from "./LayoutViewTypes";

export interface LayoutToolHost {
  layout: string;
  view: WorkbenchViewState;
  menuOpen: boolean;
  setView(action: string, name?: string): void;
  invalidateRail(): void;
  drawRail(): void;
}

const OLD_PAGES = new Set<string>();

type FrameRect = ReturnType<LayoutViewDeps["frameRect"]>;

export class LayoutToolService {
  private shownTool = "";
  private toolShown = "";
  private toolAskedAt = 0;
  private toolPlaced = "";
  private toolPopped = false;
  private toolWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private toolUp = false;
  private overlayOpen = false;

  /** Initializes the LayoutToolService instance and its dependencies. */
  constructor(
    private readonly deps: LayoutViewDeps,
    private readonly things: Record<string, ThingInfo>,
    private readonly host: LayoutToolHost,
  ) {}

  /** Returns the tool shown name value. */
  get toolShownName(): string {
    return this.toolShown;
  }

  /** Returns the tone popped value. */
  get tonePopped(): boolean {
    return this.toolPopped;
  }

  /** Clears the tool shown. */
  clearToolShown(): void {
    this.toolShown = "";
  }

  /** Implements the `dispatchTool` helper in the layout tool service module. */
  dispatchTool(half: string | null | undefined): void {
    const data = half ? buildToolCard(this.deps, this.things, this.host.layout, half) : null;
    const key = data ? JSON.stringify([data.half, data.canExpand, data.look]) : "";
    if (key === this.shownTool) return;
    this.shownTool = key;
    this.deps.dispatch({ type: "ui", patch: { tool: data } });
  }

  /** Implements the `toolArrived` helper in the layout tool service module. */
  toolArrived(): void {
    this.toolUp = true;
    if (this.toolWaitTimer) clearTimeout(this.toolWaitTimer);
    this.deps.dispatch({ type: "ui", patch: { toneOpenError: null } });
  }

  /** Implements the `toolFailed` helper in the layout tool service module. */
  toolFailed(text: string): void {
    this.send2page("tone-failed", text);
  }

  /** Implements the `toolPresentation` helper in the layout tool service module. */
  toolPresentation(mode: string | undefined): void {
    if (!this.toolShown) return;
    const out = mode === "floating";
    if (out === this.toolPopped) return;
    this.toolPopped = out;
    this.host.invalidateRail();
    if (out && this.host.view.full === this.toolShown) this.host.setView("back");
    else if (!out && this.host.view.full !== this.toolShown) this.host.setView("open", this.toolShown);
    this.host.drawRail();
  }

  /** Implements the `toolClosed` helper in the layout tool service module. */
  toolClosed(): void {
    const was = this.toolShown;
    if (was === "tone") this.toneGone();
    this.toolShown = "";
    this.toolPopped = false;
    this.host.invalidateRail();
    this.host.drawRail();
    if (Date.now() - this.toolAskedAt < 2500) {
      this.syncTool();
      return;
    }
    if (was) this.host.setView("close", was);
  }

  /** Implements the `toneGone` helper in the layout tool service module. */
  toneGone(): void {
    this.deps.server.toneTray = null;
    this.deps.toneService.resetShown();
    if (this.deps.server.state && this.deps.server.catalog) this.deps.chainService.publish();
  }

  /** Synchronizes the tool. */
  syncTool(): void {
    const want = this.host.view.full || this.host.view.half;
    const name = this.deps.server.visible && OLD_PAGES.has(want) ? want : "";
    if (!name) {
      this.closeToolWhenHidden();
      return;
    }
    const rect = this.deps.frameRect();
    const key = JSON.stringify(rect);
    if (this.toolShown && this.toolShown !== name && this.toolPopped) this.undockTool();
    if (this.toolShown !== name) this.openTool(name, rect, key);
    else if (this.toolPopped) this.dockTool(rect, key);
    else this.placeTool(rect);
  }

  /** Implements the `retryTone` helper in the layout tool service module. */
  retryTone(): void {
    this.deps.dispatch({ type: "ui", patch: { toneOpenError: null } });
    const name = this.toolShown;
    this.toolShown = "";
    if (name) this.syncTool();
  }

  /** Implements the `chainBackTone` helper in the layout tool service module. */
  chainBackTone(): void {
    if (this.toolPopped) this.deps.ask("toolFront");
    else this.host.setView("rail", "tone");
  }

  /** Sets the overlay open. */
  setOverlayOpen(open: boolean): void {
    this.overlayOpen = !!open;
    if (this.toolShown && !this.toolPopped) this.syncTool();
  }

  /** Implements the `topMenuOpen` helper in the layout tool service module. */
  private topMenuOpen(): boolean {
    return this.deps.presetService.presetListOpen || this.host.menuOpen || this.overlayOpen;
  }

  /** Closes the tool when hidden. */
  private closeToolWhenHidden(): void {
    if (!this.toolShown || this.toolPopped) return;
    if (this.toolShown === "tone") this.toneGone();
    this.toolShown = "";
    this.deps.ask("toolClose");
  }

  /** Implements the `undockTool` helper in the layout tool service module. */
  private undockTool(): void {
    this.toolPopped = false;
    this.host.invalidateRail();
    this.host.drawRail();
  }

  /** Opens the tool. */
  private openTool(name: string, rect: FrameRect, key: string): void {
    this.toolShown = name;
    this.toolPlaced = key;
    this.toolAskedAt = Date.now();
    this.deps.ask("tool", { name, ...rect });
    this.waitForTool();
  }

  /** Implements the `dockTool` helper in the layout tool service module. */
  private dockTool(rect: FrameRect, key: string): void {
    this.toolPlaced = key;
    this.toolPopped = false;
    this.host.invalidateRail();
    this.host.drawRail();
    this.deps.ask("toolDock", rect);
  }

  /** Implements the `placeTool` helper in the layout tool service module. */
  private placeTool(rect: FrameRect): void {
    const hide = this.topMenuOpen();
    const place = hide ? { ...rect, hide: true } : rect;
    const placed = JSON.stringify(place);
    if (placed === this.toolPlaced) return;
    this.toolPlaced = placed;
    this.deps.ask("toolPlace", place);
  }

  /** Waits the for tool. */
  private waitForTool(): void {
    this.toolUp = false;
    if (this.toolWaitTimer) clearTimeout(this.toolWaitTimer);
    this.toolWaitTimer = setTimeout(() => {
      if (this.toolUp || !this.toolShown || this.host.view.full !== this.toolShown) return;
      this.send2page("tone-not-open");
    }, TOOL_WAIT_MS);
  }

  /** Implements the `send2page` helper in the layout tool service module. */
  private send2page(why: string, said?: string): void {
    if (this.toolWaitTimer) clearTimeout(this.toolWaitTimer);
    this.deps.dispatch({
      type: "ui",
      patch: { toneOpenError: said || "HX Edit had no place to open it. Pick a block in the chain, then try again." },
    });
    if (!said) this.deps.ask("toolClose", { why });
  }
}
