// The stage scene: which scene is shown for the current preset, and its pin state.

import { workbenchSceneSettled } from "../../../domain/workbench";
import type { BlockFactsService } from "./BlockFactsService";
import type { ChainService } from "./ChainService";
import type { FloorLookService } from "./FloorLookService";
import type { ServerSnapshot } from "./ServerSnapshotStore";

export interface LayoutStageDeps {
  server: ServerSnapshot;
  dispatch: (action: unknown) => void;
  ask: (name: string, value?: unknown) => void;
  blockFacts: BlockFactsService;
  chainService: ChainService;
  lookService: FloorLookService;
  getLayout: () => string;
}

export class LayoutStageService {
  private shownScene = "";
  private frozenScene: { key: string; name: string } | null = null;
  private sceneTrack: { key: string; sig: string; since: number } | null = null;
  private sceneTimer: ReturnType<typeof setTimeout> | null = null;

  /** Initializes the LayoutStageService instance and its dependencies. */
  constructor(private readonly deps: LayoutStageDeps) {}

  /** Implements the `scenePinned` helper in the layout stage service module. */
  scenePinned(): boolean {
    return this.deps.server.options.scenePin !== false;
  }

  /** Returns the stage key. */
  stageKey(): unknown[] {
    return [this.stageScene(), !!this.deps.server.look, this.scenePinned()];
  }

  /** Implements the `stageScene` helper in the layout stage service module. */
  stageScene(): string | null {
    const look = this.deps.server.look as { presets?: Record<string, { scene?: string }> } | null;
    const mine = look && this.deps.lookService.presetLook();
    const whole = mine && this.deps.lookService.usableScene(mine.scene);
    if (whole) return whole;
    if (!this.scenePinned()) return this.followScene();
    const key = this.sceneKey();
    if (this.frozenScene && this.frozenScene.key === key) return this.frozenScene.name;
    const name = this.followScene();
    const state = this.deps.server.state;
    const sig = JSON.stringify([
      (state?.blocks || []).map((block) => [block.dsp, block.id, block.model, block.slot]),
      state?.selected && [state.selected.dsp, state.selected.id],
    ]);
    const check = workbenchSceneSettled(this.sceneTrack, key, sig, Date.now());
    this.sceneTrack = check.track;
    if (check.settled && state && state.blocks.length && state.selected) {
      this.frozenScene = { key, name: name || "" };
      if (this.sceneTimer) clearTimeout(this.sceneTimer);
    } else {
      if (this.sceneTimer) clearTimeout(this.sceneTimer);
      this.sceneTimer = setTimeout(() => {
        if (this.deps.getLayout() === "stage") {
          this.deps.chainService.invalidate();
          this.deps.chainService.publish(true);
          this.syncStage();
        }
      }, 750);
    }
    return name;
  }

  /** Synchronizes the stage. */
  syncStage(): void {
    const on = this.deps.getLayout() === "stage" && !!this.deps.server.catalog;
    if (!on) {
      if (this.shownScene !== "") {
        this.shownScene = "";
        this.deps.dispatch({ type: "stage", stage: null });
      }
      return;
    }
    const name = this.deps.server.state ? this.stageScene() : null;
    const catalog = this.deps.server.catalog as {
      scenes?: Record<string, { pictures?: string[]; focus?: unknown }>;
    } | null;
    const scene = name ? catalog?.scenes?.[name] : undefined;
    const picture = scene?.pictures?.[0] || "";
    const key = picture + "|" + ((scene && scene.focus) || "");
    if (key === this.shownScene) return;
    this.shownScene = key;
    this.deps.dispatch({
      type: "stage",
      stage: { on: true, key, picture, focus: scene && Array.isArray(scene.focus) ? scene.focus : null },
    });
  }

  /** Toggles the scene pin. */
  toggleScenePin(): void {
    const pinned = this.scenePinned();
    this.frozenScene = pinned ? null : { key: this.sceneKey(), name: this.stageScene() || "" };
    this.deps.server.options = { ...this.deps.server.options, scenePin: !pinned };
    this.deps.ask("scenePin", !pinned);
    this.deps.chainService.invalidate();
    this.deps.chainService.publish(true);
    this.syncStage();
  }

  /** Returns the scene key. */
  private sceneKey(): string {
    const preset = this.deps.server.state?.preset;
    return JSON.stringify(preset ? [preset.setlist, preset.number, preset.name] : null);
  }

  /** Implements the `followScene` helper in the layout stage service module. */
  private followScene(): string | null {
    const now = this.deps.blockFacts.current();
    if (this.deps.server.look)
      return now && this.deps.blockFacts.isChain(now)
        ? this.deps.lookService.blockScene(now).name
        : this.deps.lookService.defaultSceneOf("default");
    const catalog = this.deps.server.catalog as { scenes?: Record<string, unknown> } | null;
    if (now) {
      const scene = this.deps.lookService.usableScene(this.deps.blockFacts.model(now).scene as string | undefined);
      if (scene) return scene;
    }
    return Object.keys(catalog?.scenes || {})[0] || null;
  }
}
