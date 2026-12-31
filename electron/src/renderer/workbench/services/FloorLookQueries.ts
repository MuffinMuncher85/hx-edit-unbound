// Lookups over the session snapshot and catalog that the Floor look views share.

import type { Block } from "../../../shared/types/preset";
import type { FloorLookContext } from "./FloorLookContext";
import type { LookState, PictureInfo, PresetLookState, SceneInfo } from "./FloorLookTypes";

/** Implements the `usableScene` helper in the floor look queries module. */
export function usableScene(ctx: FloorLookContext, name: string | null | undefined): string | null {
  return name && scenes(ctx)[name] ? name : null;
}

/** Implements the `presetLook` helper in the floor look queries module. */
export function presetLook(ctx: FloorLookContext): PresetLookState | null {
  const kept = keptLook(ctx);
  return kept && kept.name === (ctx.deps.server.state?.preset?.name || "") ? kept : null;
}

/** Implements the `defaultSceneOf` helper in the floor look queries module. */
export function defaultSceneOf(ctx: FloorLookContext, key: string): string | null {
  const lookState = look(ctx) || {};
  return key === "default"
    ? usableScene(ctx, lookState.assign?.default)
    : usableScene(ctx, lookState.assign?.category?.[key]) || usableScene(ctx, lookState.assign?.default);
}

/** Implements the `blockScene` helper in the floor look queries module. */
export function blockScene(ctx: FloorLookContext, block: Block): { name: string | null; from: string } {
  const mine = presetLook(ctx);
  const whole = mine && usableScene(ctx, mine.scene);
  const own = usableScene(ctx, mine && mine.blocks?.[lookBlockKey(ctx, block)]?.scene);
  const under = whole || defaultSceneOf(ctx, kindKeyOf(ctx, block));
  return own && own !== under ? { name: own, from: "own" } : { name: under, from: whole ? "preset" : "default" };
}

/** Implements the `givenPicture` helper in the floor look queries module. */
export function givenPicture(ctx: FloorLookContext, block: Block): string | null {
  const id = presetLook(ctx)?.blocks?.[lookBlockKey(ctx, block)]?.picture;
  const all = pictures(ctx);
  return id && all[id] ? id : null;
}

/** Implements the `ownPictureId` helper in the floor look queries module. */
export function ownPictureId(ctx: FloorLookContext, block: Block): string | null {
  const taken = ctx.deps.blockFacts.capture(block);
  if (taken && taken.icon) return "capture:" + taken.icon;
  const picture = ctx.deps.blockFacts.model(block).picture;
  return typeof picture === "string" ? picture : null;
}

/** Implements the `lookPictures` helper in the floor look queries module. */
export function lookPictures(ctx: FloorLookContext, block: Block): string[] {
  const given = givenPicture(ctx, block);
  return given
    ? (pictures(ctx)[given]?.urls || []).concat(ctx.deps.blockFacts.pictures(block))
    : ctx.deps.blockFacts.pictures(block);
}

/** Implements the `kindFor` helper in the floor look queries module. */
export function kindFor(ctx: FloorLookContext, block: Block): string {
  const key = kindKeyOf(ctx, block);
  const categories = look(ctx)?.categories || [];
  return categories.some(([k]) => k === key) ? key : "default";
}

/** Implements the `lookBlock` helper in the floor look queries module. */
export function lookBlock(ctx: FloorLookContext): Block | null {
  const now = ctx.deps.blockFacts.current();
  return now && ctx.deps.blockFacts.isChain(now) ? now : null;
}

/** Returns the look block key. */
export function lookBlockKey(ctx: FloorLookContext, block: Block | null | undefined): string {
  return block && ctx.deps.blockFacts.isNam(block) && Number.isInteger(block.slot)
    ? "slot:" + String(block.slot)
    : String(block?.model || "");
}

/** Implements the `lookKinds` helper in the floor look queries module. */
export function lookKinds(ctx: FloorLookContext): [string, string][] {
  const lookState = look(ctx);
  return [...(lookState?.categories || []), ["default", "Everything else"]];
}

/** Implements the `kindLabel` helper in the floor look queries module. */
export function kindLabel(ctx: FloorLookContext, key: string): string {
  const found = lookKinds(ctx).find(([k]) => k === key) || [key, key];
  return String(found[1]);
}

/** Implements the `kindKeyOf` helper in the floor look queries module. */
export function kindKeyOf(ctx: FloorLookContext, block: Block): string {
  return ctx.deps.blockFacts.isNam(block) ? "amp" : String(ctx.deps.blockFacts.model(block).key || "");
}

/** Implements the `blocksOfKind` helper in the floor look queries module. */
export function blocksOfKind(ctx: FloorLookContext, key: string): Block[] {
  const blocks = ctx.deps.server.state?.blocks || [];
  return blocks.filter((block) => ctx.deps.blockFacts.isChain(block) && kindFor(ctx, block) === key);
}

/** Implements the `factoryOf` helper in the floor look queries module. */
export function factoryOf(ctx: FloorLookContext, key: string): string | undefined {
  const lookState = look(ctx);
  return key === "default" ? lookState?.factory?.default : lookState?.factory?.category?.[key];
}

/** Implements the `keptLook` helper in the floor look queries module. */
export function keptLook(ctx: FloorLookContext): PresetLookState | null {
  const key = presetKey(ctx);
  return (ctx.deps.server.look && key && look(ctx)?.presets?.[key]) || null;
}

/** Returns the preset key. */
export function presetKey(ctx: FloorLookContext): string | null {
  const setlist = ctx.deps.setlistOf();
  const preset = ctx.deps.server.state?.preset;
  return setlist !== null && preset && Number.isInteger(preset.number) ? setlist + ":" + preset.number : null;
}

/** Implements the `presetRef` helper in the floor look queries module. */
export function presetRef(ctx: FloorLookContext): { setlist: number | null; number: number } {
  return { setlist: ctx.deps.setlistOf(), number: presetNumber(ctx) };
}

/** Implements the `presetNumber` helper in the floor look queries module. */
export function presetNumber(ctx: FloorLookContext): number {
  return ctx.deps.server.state?.preset?.number ?? 0;
}

/** Returns the scene name. */
export function sceneName(ctx: FloorLookContext, name: string | null | undefined): string {
  return (name && scenes(ctx)[name]?.name) || "";
}

/** Implements the `sceneThumb` helper in the floor look queries module. */
export function sceneThumb(ctx: FloorLookContext, name: string | null | undefined): string {
  const scene = name ? scenes(ctx)[name] : undefined;
  return scene ? scene.small?.picture || (scene.pictures || [])[(scene.pictures || []).length - 1] || "" : "";
}

/** Implements the `scenes` helper in the floor look queries module. */
export function scenes(ctx: FloorLookContext): Record<string, SceneInfo> {
  const catalog = ctx.deps.server.catalog as { scenes?: Record<string, SceneInfo> } | null;
  return catalog?.scenes || {};
}

/** Implements the `pictures` helper in the floor look queries module. */
export function pictures(ctx: FloorLookContext): Record<string, PictureInfo> {
  const catalog = ctx.deps.server.catalog as { pictures?: Record<string, PictureInfo> } | null;
  return catalog?.pictures || {};
}

/** Implements the `look` helper in the floor look queries module. */
export function look(ctx: FloorLookContext): LookState | null {
  return ctx.deps.server.look as LookState | null;
}
