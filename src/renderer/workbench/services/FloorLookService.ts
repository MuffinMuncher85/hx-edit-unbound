// Floor look: the picked block on its scene, the preset's look, the defaults for each kind, and the Art packs tab.
// The page only projects the looks the session sends; every choice goes back as a "look" ask.

import type { Block } from "../../../shared/types/preset";
import { runLookOp } from "./FloorLookActions";
import type { FloorLookContext, FloorLookDeps, FloorLookOp, FloorLookState } from "./FloorLookContext";
import { buildLookModel } from "./FloorLookModel";
import { followLookBlock, lookPublishKey } from "./FloorLookPublish";
import {
  blockScene,
  defaultSceneOf,
  givenPicture,
  kindFor,
  lookBlock,
  lookBlockKey,
  lookKinds,
  lookPictures,
  ownPictureId,
  presetLook,
  sceneName,
  usableScene,
} from "./FloorLookQueries";
import type { PresetLookState } from "./FloorLookTypes";

export type { FloorLookDeps } from "./FloorLookContext";

export class FloorLookService {
  private readonly state: FloorLookState = {
    scope: "block",
    part: "scene",
    kind: "amp",
    find: "",
    followed: "",
    shown: "",
  };
  private readonly deps: FloorLookDeps;
  private readonly ctx: FloorLookContext;

  constructor(deps: FloorLookDeps) {
    this.deps = deps;
    this.ctx = { deps, state: this.state };
  }

  setScope(scope: string): void {
    this.state.scope = scope;
    this.state.part = "scene";
    this.state.shown = "";
    this.publish();
  }

  setPart(part: string): void {
    this.state.part = part;
    this.state.shown = "";
    this.publish();
  }

  setKind(kind: string): void {
    this.state.kind = kind;
    this.state.shown = "";
    this.publish();
  }

  setFind(text: string): void {
    this.state.find = String(text || "");
    this.state.shown = "";
    this.publish();
  }

  resetShown(): void {
    this.state.shown = "";
  }

  do(op: FloorLookOp | null | undefined): void {
    runLookOp(this.ctx, op);
  }

  publish(): void {
    const view = this.deps.view();
    const full = view.full === "look";
    const half = !view.full && view.half === "look";
    if ((!full && !half) || !this.deps.server.catalog || !this.deps.server.state) return;
    if (!this.deps.server.look) {
      this.deps.dispatch({ type: "ui", patch: { lookView: null } });
      this.deps.dispatchTool(half ? "look" : "");
      return;
    }
    followLookBlock(this.ctx);
    const key = lookPublishKey(this.ctx, full, half);
    if (key === this.state.shown) return;
    this.state.shown = key;
    this.deps.dispatch({ type: "ui", patch: { lookView: buildLookModel(this.ctx) } });
    if (half) this.deps.dispatchTool("look");
  }

  buildModel(): Record<string, unknown> {
    return buildLookModel(this.ctx);
  }

  usableScene(name: string | null | undefined): string | null {
    return usableScene(this.ctx, name);
  }

  presetLook(): PresetLookState | null {
    return presetLook(this.ctx);
  }

  defaultSceneOf(key: string): string | null {
    return defaultSceneOf(this.ctx, key);
  }

  blockScene(block: Block): { name: string | null; from: string } {
    return blockScene(this.ctx, block);
  }

  givenPicture(block: Block): string | null {
    return givenPicture(this.ctx, block);
  }

  ownPictureId(block: Block): string | null {
    return ownPictureId(this.ctx, block);
  }

  lookPictures(block: Block): string[] {
    return lookPictures(this.ctx, block);
  }

  kindFor(block: Block): string {
    return kindFor(this.ctx, block);
  }

  lookBlock(): Block | null {
    return lookBlock(this.ctx);
  }

  lookBlockKey(block: Block | null | undefined): string {
    return lookBlockKey(this.ctx, block);
  }

  lookKinds(): [string, string][] {
    return lookKinds(this.ctx);
  }

  sceneName(name: string | null | undefined): string {
    return sceneName(this.ctx, name);
  }
}
