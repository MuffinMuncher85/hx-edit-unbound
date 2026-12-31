// Per-scope look models: the defaults for each kind, the preset's look and the picked block's look.

import type { Block } from "../../../shared/types/preset";
import type { FloorLookContext } from "./FloorLookContext";
import { blockPictureGrid, blockSceneGrid, sceneGridData } from "./FloorLookGrid";
import {
  blockScene,
  defaultSceneOf,
  factoryOf,
  givenPicture,
  keptLook,
  kindLabel,
  lookKinds,
  lookPictures,
  ownPictureId,
  pictures,
  presetLook,
  presetNumber,
  sceneName,
  sceneThumb,
  usableScene,
} from "./FloorLookQueries";

/** Implements the `kindRows` helper in the floor look kind models module. */
function kindRows(ctx: FloorLookContext): { moved: number; types: Record<string, unknown>[] } {
  let moved = 0;
  const types = lookKinds(ctx).map(([key, words]) => {
    const changed = !!usableScene(ctx, factoryOf(ctx, key)) && defaultSceneOf(ctx, key) !== factoryOf(ctx, key);
    if (changed) moved++;
    return {
      key,
      label: words,
      on: key === ctx.state.kind,
      changed,
      title: changed ? "Changed from " + sceneName(ctx, factoryOf(ctx, key)) : "",
    };
  });
  return { moved, types };
}

/** Returns the defaults model. */
export function defaultsModel(
  ctx: FloorLookContext,
  say: Record<string, unknown>[],
  topActions: Record<string, unknown>[],
): { moved: number; what: Record<string, unknown>; grid: Record<string, unknown> } {
  const label = kindLabel(ctx, ctx.state.kind);
  const now = defaultSceneOf(ctx, ctx.state.kind);
  const starting = factoryOf(ctx, ctx.state.kind);
  say.push(
    { b: ctx.state.kind === "default" ? "Every other kind of block" : "Every " + label + " block" },
    { t: ", in every preset, unless a preset or a block has a look of its own. These are what the Floor shows." },
  );
  const rows = kindRows(ctx);
  topActions.push({
    label: ctx.deps.modeWord("Save for the Floor", "Keep in demo session"),
    primary: true,
    op: { kind: "saveLook" },
    title: "Writes the file the Floor’s picture tool reads: the default backgrounds and the capture pictures",
  });
  const grid = sceneGridData(ctx, now, "default", { category: ctx.state.kind, marked: usableScene(ctx, starting) });
  return { moved: rows.moved, what: { type: "kinds", items: rows.types }, grid };
}

/** Returns the preset model. */
export function presetModel(
  ctx: FloorLookContext,
  say: Record<string, unknown>[],
  topActions: Record<string, unknown>[],
): { what: Record<string, unknown>; grid: Record<string, unknown>; adoptName: string } {
  const kept = keptLook(ctx);
  const cur = presetLook(ctx);
  const selected = cur && usableScene(ctx, cur.scene);
  say.push(
    { b: ctx.deps.number3(presetNumber(ctx)) + " " + (ctx.deps.server.state?.preset?.name || "") },
    { t: ". Every block in this preset that has no look of its own." },
  );
  const adoptName = kept && !cur ? kept.name || "" : "";
  const what = {
    type: "preset",
    whole: !!selected,
    background: selected ? sceneThumb(ctx, selected) : "",
    label: selected ? sceneName(ctx, selected) : "By kind of block",
  };
  const grid = sceneGridData(ctx, selected, "preset", { none: "By kind of block" });
  if (cur) topActions.push({ label: "Put this preset back on the defaults", op: { kind: "clearPreset" } });
  return { what, grid, adoptName };
}

/** Returns the block model. */
export function blockModel(
  ctx: FloorLookContext,
  block: Block,
  say: Record<string, unknown>[],
  topActions: Record<string, unknown>[],
  whole: string | null | false,
): { what: Record<string, unknown>; grid: Record<string, unknown> } {
  const model = ctx.deps.blockFacts.model(block);
  const from = blockScene(ctx, block);
  const given = givenPicture(ctx, block);
  const shownId = given || ownPictureId(ctx, block);
  say.push(
    { b: ctx.deps.blockFacts.title(block) },
    { t: " in " + presetWords(ctx) + ". Only this block, only in this preset. Everything else keeps its look." },
  );
  const what = blockParts(ctx, block, from, given);
  const grid =
    ctx.state.part === "scene"
      ? blockSceneGrid(ctx, block, from, whole, topActions)
      : blockPictureGrid(ctx, block, model, shownId, given, topActions);
  return { what, grid };
}

/** Implements the `blockParts` helper in the floor look kind models module. */
function blockParts(
  ctx: FloorLookContext,
  block: Block,
  from: { name: string | null; from: string },
  given: string | null,
): Record<string, unknown> {
  const all = pictures(ctx);
  return {
    type: "parts",
    items: [
      {
        id: "scene",
        words: "Background",
        now: sceneName(ctx, from.name),
        changed: from.from === "own",
        background: sceneThumb(ctx, from.name),
      },
      {
        id: "picture",
        words: "Picture",
        now: given ? all[given]?.name : ctx.deps.blockFacts.title(block),
        changed: !!given,
        urls: lookPictures(ctx, block),
      },
    ],
  };
}

/** Implements the `presetWords` helper in the floor look kind models module. */
function presetWords(ctx: FloorLookContext): string {
  return ctx.deps.number3(presetNumber(ctx)) + " " + (ctx.deps.server.state?.preset?.name || "");
}
