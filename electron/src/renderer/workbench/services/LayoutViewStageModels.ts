// The stage scene's size, gear-class and picture models for the layout service.

import type { ChainPath } from "../../../domain/workbench/chain/chain";
import type { Block } from "../../../shared/types/preset";
import { STAGE_BIG, STAGE_BIG_GEAR } from "./LayoutViewAssets";
import type { LayoutSize, LayoutViewDeps } from "./LayoutViewTypes";

/** Builds the stage sizes. */
export function buildStageSizes(
  paths: ChainPath[],
  board: { clientWidth: number; clientHeight: number } | null,
): LayoutSize {
  const lanes = (paths || []).reduce((n, p) => n + (p.b ? 2 : 1), 0) || 2;
  const room = Math.max(220, (board ? board.clientHeight : 400) - 64 - 18 * Math.max(0, (paths || []).length - 1));
  const most = 170 * Math.max(1, Math.min(1.5, (board ? board.clientWidth : 1200) / 1500));
  const H = Math.round(Math.max(52, Math.min(most, room / lanes - 44)));
  return {
    YA: H + 8,
    YB: 2 * H + 52,
    TILE_H: H + 30,
    TILE_TOP: H,
    TILE_W: Math.round(Math.max(76, H * 1.15)),
    TAG: 104,
  };
}

/** Builds the gear class. */
export function buildGearClass(deps: LayoutViewDeps, block: Block): string[] {
  const taken = deps.blockFacts.capture(block);
  const big = taken
    ? STAGE_BIG_GEAR.has(String(taken.gear))
    : STAGE_BIG.has(String(deps.blockFacts.model(block).key || ""));
  return ["gear", big ? "big" : "small"];
}

/** Builds the stage pictures. */
export function buildStagePictures(deps: LayoutViewDeps, block: Block): string[] {
  const given = deps.lookService.givenPicture(block);
  const own = deps.blockFacts.pictures(block);
  const catalog = deps.server.catalog as { pictures?: Record<string, { urls?: string[] }> } | null;
  const urls = given ? catalog?.pictures?.[given]?.urls || [] : [];
  const taken = deps.blockFacts.capture(block);
  const small = taken && taken.icon && !given ? 120 : 240;
  const big = deps.chainService.tileTop * deps.pixelRatio() > small;
  return big ? urls.concat(own) : urls.slice().reverse().concat(own.slice().reverse());
}
