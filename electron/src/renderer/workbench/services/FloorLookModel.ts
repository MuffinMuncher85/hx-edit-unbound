// Builds the Floor look view model from the session's look state and the picked block.

import type { Block } from "../../../shared/types/preset";
import type { FloorLookContext } from "./FloorLookContext";
import { kindPicture } from "./FloorLookGrid";
import { blockModel, defaultsModel, presetModel } from "./FloorLookKindModels";
import {
  blockScene,
  defaultSceneOf,
  kindFor,
  kindLabel,
  lookBlock,
  lookPictures,
  presetKey,
  presetLook,
  sceneName,
  scenes,
  usableScene,
} from "./FloorLookQueries";

interface LookModelParts {
  say: Record<string, unknown>[];
  topActions: Record<string, unknown>[];
  foot: { text: string; action?: unknown };
  what: Record<string, unknown> | null;
  grid: Record<string, unknown> | null;
  adoptName: string;
}

/** Builds the look model. */
export function buildLookModel(ctx: FloorLookContext): Record<string, unknown> {
  const block = lookBlock(ctx);
  const mine = presetLook(ctx);
  const whole = mine && usableScene(ctx, mine.scene);
  const parts = lookModelParts(ctx, block, whole);
  return lookModelResult(ctx, block, mine, parts);
}

/** Implements the `lookModelParts` helper in the floor look model module. */
function lookModelParts(ctx: FloorLookContext, block: Block | null, whole: string | null | false): LookModelParts {
  const say: Record<string, unknown>[] = [];
  const topActions: Record<string, unknown>[] = [];
  const foot: { text: string; action?: unknown } = { text: "" };
  const scope = ctx.state.scope;
  if (scope === "defaults") {
    const result = defaultsModel(ctx, say, topActions);
    foot.text =
      "Save for the Floor sends these to the Floor. Normal live editing pauses while it runs; Art packs says what it has.";
    if (result.moved) foot.action = { label: "Put every default back", op: { kind: "resetDefaults" } };
    return { say, topActions, foot, what: result.what, grid: result.grid, adoptName: "" };
  }
  if (!presetKey(ctx)) {
    say.push({ t: "HX Edit has not said which preset this is yet." });
    return { say, topActions, foot, what: null, grid: null, adoptName: "" };
  }
  if (scope === "preset") return presetModelParts(ctx, say, topActions, foot);
  if (!block) {
    say.push({ t: "Click a block in the chain to change its look." });
    return { say, topActions, foot, what: null, grid: null, adoptName: "" };
  }
  return blockModelParts(ctx, block, say, topActions, foot, whole);
}

/** Implements the `presetModelParts` helper in the floor look model module. */
function presetModelParts(
  ctx: FloorLookContext,
  say: Record<string, unknown>[],
  topActions: Record<string, unknown>[],
  foot: { text: string; action?: unknown },
): LookModelParts {
  const result = presetModel(ctx, say, topActions);
  foot.text = "Focus Mode shows this at once. The Floor takes this preset’s background when HX Edit closes.";
  return { say, topActions, foot, what: result.what, grid: result.grid, adoptName: result.adoptName };
}

/** Implements the `blockModelParts` helper in the floor look model module. */
function blockModelParts(
  ctx: FloorLookContext,
  block: Block,
  say: Record<string, unknown>[],
  topActions: Record<string, unknown>[],
  foot: { text: string; action?: unknown },
  whole: string | null | false,
): LookModelParts {
  const result = blockModel(ctx, block, say, topActions, whole);
  foot.text =
    "Focus Mode shows this at once. The Floor can’t show one block’s own look yet: it shows the preset’s or the default.";
  return { say, topActions, foot, what: result.what, grid: result.grid, adoptName: "" };
}

/** Returns the look model result. */
function lookModelResult(
  ctx: FloorLookContext,
  block: Block | null,
  mine: ReturnType<typeof presetLook>,
  parts: LookModelParts,
): Record<string, unknown> {
  const scope = ctx.state.scope;
  const byKind = scope === "defaults";
  const fits = block && (!byKind || kindFor(ctx, block) === ctx.state.kind);
  const scene = lookScene(ctx, block, mine, byKind);
  const pic = lookStagePicture(ctx, block, byKind, fits);
  const sc = scenes(ctx)[scene || ""];
  const captures = lookCaptures(ctx);
  return {
    scope,
    part: ctx.state.part,
    say: parts.say,
    what: parts.what,
    grid: parts.grid,
    topActions: parts.topActions,
    foot: parts.foot,
    adoptName: parts.adoptName,
    scopes: ["block", "preset", "defaults", "packs"],
    floor: ctx.deps.server.floor,
    packsDot: ctx.deps.tabDot(ctx.deps.server.floor),
    stage: lookStage(ctx, block, fits, byKind, scene, pic, sc),
    capturePictures: lookCapturePictures(ctx, captures),
  };
}

/** Implements the `lookScene` helper in the floor look model module. */
function lookScene(
  ctx: FloorLookContext,
  block: Block | null,
  mine: ReturnType<typeof presetLook>,
  byKind: boolean,
): string | null {
  if (byKind) return defaultSceneOf(ctx, ctx.state.kind);
  if (block) return blockScene(ctx, block).name;
  return (mine && usableScene(ctx, mine.scene)) || defaultSceneOf(ctx, "default");
}

/** Implements the `lookStagePicture` helper in the floor look model module. */
function lookStagePicture(
  ctx: FloorLookContext,
  block: Block | null,
  byKind: boolean,
  fits: boolean | null,
): { urls: string[]; name: string } {
  if (fits) return { urls: lookPictures(ctx, block as Block), name: ctx.deps.blockFacts.title(block as Block) };
  if (byKind) return kindPicture(ctx, ctx.state.kind);
  return { urls: [], name: "" };
}

/** Implements the `lookCaptures` helper in the floor look model module. */
function lookCaptures(ctx: FloorLookContext): Array<{ icon?: string; slot?: number; name?: string }> {
  const raw = ((ctx.deps.server.state?.captures as unknown[] | undefined) || []) as Array<{
    icon?: string;
    slot?: number;
    name?: string;
  }>;
  return raw.filter((capture) => capture.icon);
}

/** Implements the `lookStage` helper in the floor look model module. */
function lookStage(
  ctx: FloorLookContext,
  block: Block | null,
  fits: boolean | null,
  byKind: boolean,
  scene: string | null,
  pic: { urls: string[]; name: string },
  sc: { pictures?: string[] } | undefined,
): Record<string, unknown> {
  return {
    background: sc ? 'url("' + (sc.pictures || [])[(sc.pictures || []).length - 1] + '")' : "",
    pictureUrls: pic.urls,
    title: pic.name || "No block picked",
    sub: fits ? kindLabel(ctx, kindFor(ctx, block as Block)) : byKind ? sceneName(ctx, scene) : "",
  };
}

/** Implements the `lookCapturePictures` helper in the floor look model module. */
function lookCapturePictures(
  ctx: FloorLookContext,
  captures: Array<{ icon?: string; slot?: number; name?: string }>,
): Record<string, unknown> {
  return {
    count: captures.length,
    items: captures.slice(0, 10).map((capture) => ({
      slot: capture.slot,
      name: capture.name,
      urls: ctx.deps.blockFacts.captureUrls(capture),
    })),
  };
}
