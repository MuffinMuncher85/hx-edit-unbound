// Scene and picture grid cells for the Floor look view.

import type { Block } from "../../../shared/types/preset";
import type { ModelFacts } from "./BlockFactsService";
import type { FloorLookContext } from "./FloorLookContext";
import {
  blocksOfKind,
  defaultSceneOf,
  kindFor,
  kindKeyOf,
  kindLabel,
  lookBlock,
  lookBlockKey,
  lookPictures,
  pictures,
  sceneName,
  sceneThumb,
  scenes,
} from "./FloorLookQueries";

interface SceneGridExtra {
  category?: string;
  key?: string;
  none?: string;
  marked?: string | null;
  mark?: string;
}

/** Implements the `sceneGridData` helper in the floor look grid module. */
export function sceneGridData(
  ctx: FloorLookContext,
  now: string | null | undefined,
  scope: string,
  extra: SceneGridExtra = {},
): Record<string, unknown> {
  const cells: Record<string, unknown>[] = [];
  if (extra.none)
    cells.push({ name: null, label: extra.none, current: !now, marked: false, mark: "", title: "", thumb: "" });
  for (const name of Object.keys(scenes(ctx))) cells.push(sceneCell(ctx, name, now, extra));
  return {
    type: "scenes",
    scope,
    category: extra.category === undefined ? null : extra.category,
    key: extra.key || null,
    none: extra.none || null,
    now,
    marked: extra.marked || null,
    mark: extra.mark || "Default",
    cells,
  };
}

/** Implements the `sceneCell` helper in the floor look grid module. */
function sceneCell(
  ctx: FloorLookContext,
  name: string,
  now: string | null | undefined,
  extra: SceneGridExtra,
): Record<string, unknown> {
  const marked = name === extra.marked;
  return {
    name,
    label: sceneName(ctx, name),
    current: name === now,
    marked,
    mark: marked ? extra.mark || "Default" : "",
    title: marked ? sceneName(ctx, name) + " (" + (extra.mark || "Default").toLowerCase() + ")" : sceneName(ctx, name),
    thumb: sceneThumb(ctx, name),
  };
}

/** Implements the `blockSceneGrid` helper in the floor look grid module. */
export function blockSceneGrid(
  ctx: FloorLookContext,
  block: Block,
  from: { name: string | null; from: string },
  whole: string | null | false,
  topActions: Record<string, unknown>[],
): Record<string, unknown> {
  const grid = sceneGridData(ctx, from.name, "block", {
    key: lookBlockKey(ctx, block),
    marked: whole || defaultSceneOf(ctx, kindKeyOf(ctx, block)),
    mark: whole ? "Preset" : "Default",
  });
  if (from.from === "own")
    topActions.push({
      label: whole ? "Use the preset’s" : "Use the default",
      op: { kind: "scene", scope: "block", name: null, key: lookBlockKey(ctx, block) },
    });
  return grid;
}

/** Implements the `blockPictureGrid` helper in the floor look grid module. */
export function blockPictureGrid(
  ctx: FloorLookContext,
  block: Block,
  model: ModelFacts,
  shownId: string | null,
  given: string | null,
  topActions: Record<string, unknown>[],
): Record<string, unknown> {
  const query = ctx.state.find.trim().toLowerCase();
  const group = ctx.deps.blockFacts.isNam(block) ? "NAM" : model.category;
  const all = Object.entries(pictures(ctx)).filter(
    ([, picture]) => !query || (picture.name || "").toLowerCase().includes(query),
  );
  const list = (query ? all : all.filter(([id, picture]) => picture.group === group || id === shownId)).slice(0, 80);
  const grid = {
    type: "pictures",
    query: ctx.state.find,
    empty: !list.length,
    cells: list.map(([id, picture]) => ({ id, name: picture.name, urls: picture.urls, on: id === shownId })),
  };
  if (given) topActions.push({ label: "Use its own", op: { kind: "picture", id: null } });
  return grid;
}

/** Implements the `kindPicture` helper in the floor look grid module. */
export function kindPicture(ctx: FloorLookContext, key: string): { urls: string[]; name: string } {
  const now = lookBlock(ctx);
  const mine = now && kindFor(ctx, now) === key ? now : blocksOfKind(ctx, key)[0];
  if (mine) return { urls: lookPictures(ctx, mine), name: ctx.deps.blockFacts.title(mine) };
  const label = kindLabel(ctx, key);
  const found = Object.values(pictures(ctx)).find((picture) => picture.group === label);
  return found ? { urls: found.urls || [], name: label } : { urls: [], name: label };
}
