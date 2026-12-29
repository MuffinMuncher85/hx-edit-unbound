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

  constructor(
    private readonly deps: LayoutViewDeps,
    private readonly things: Record<string, ThingInfo>,
    private readonly host: LayoutToolHost,
  ) {}

  get toolShownName(): string {
    return this.toolShown;
  }

  get tonePopped(): boolean {
    return this.toolPopped;
  }

  clearToolShown(): void {
    this.toolShown = "";
  }

  dispatchTool(half: string | null | undefined): void {
    const data = half ? buildToolCard(this.deps, this.things, this.host.layout, half) : null;
    const key = data ? JSON.stringify([data.half, data.canExpand, data.look]) : "";
    if (key === this.shownTool) return;
    this.shownTool = key;
    this.deps.dispatch({ type: "ui", patch: { tool: data } });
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
    this.host.invalidateRail();
    if (out && this.host.view.full === this.toolShown) this.host.setView("back");
    else if (!out && this.host.view.full !== this.toolShown) this.host.setView("open", this.toolShown);
    this.host.drawRail();
  }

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

  toneGone(): void {
    this.deps.server.toneTray = null;
    this.deps.toneService.resetShown();
    if (this.deps.server.state && this.deps.server.catalog) this.deps.chainService.publish();
  }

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

  retryTone(): void {
    this.deps.dispatch({ type: "ui", patch: { toneOpenError: null } });
    const name = this.toolShown;
    this.toolShown = "";
    if (name) this.syncTool();
  }

  chainBackTone(): void {
    if (this.toolPopped) this.deps.ask("toolFront");
    else this.host.setView("rail", "tone");
  }

  setOverlayOpen(open: boolean): void {
    this.overlayOpen = !!open;
    if (this.toolShown && !this.toolPopped) this.syncTool();
  }

  private topMenuOpen(): boolean {
    return this.deps.presetService.presetListOpen || this.host.menuOpen || this.overlayOpen;
  }

  private closeToolWhenHidden(): void {
    if (!this.toolShown || this.toolPopped) return;
    if (this.toolShown === "tone") this.toneGone();
    this.toolShown = "";
    this.deps.ask("toolClose");
  }

  private undockTool(): void {
    this.toolPopped = false;
    this.host.invalidateRail();
    this.host.drawRail();
  }

  private openTool(name: string, rect: FrameRect, key: string): void {
    this.toolShown = name;
    this.toolPlaced = key;
    this.toolAskedAt = Date.now();
    this.deps.ask("tool", { name, ...rect });
    this.waitForTool();
  }

  private dockTool(rect: FrameRect, key: string): void {
    this.toolPlaced = key;
    this.toolPopped = false;
    this.host.invalidateRail();
    this.host.drawRail();
    this.deps.ask("toolDock", rect);
  }

  private placeTool(rect: FrameRect): void {
    const hide = this.topMenuOpen();
    const place = hide ? { ...rect, hide: true } : rect;
    const placed = JSON.stringify(place);
    if (placed === this.toolPlaced) return;
    this.toolPlaced = placed;
    this.deps.ask("toolPlace", place);
  }

  private waitForTool(): void {
    this.toolUp = false;
    if (this.toolWaitTimer) clearTimeout(this.toolWaitTimer);
    this.toolWaitTimer = setTimeout(() => {
      if (this.toolUp || !this.toolShown || this.host.view.full !== this.toolShown) return;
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
