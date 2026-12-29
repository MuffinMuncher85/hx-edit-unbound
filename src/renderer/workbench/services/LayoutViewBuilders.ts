// The mini, tool-card and view-header models for the layout service.

import { workbenchSizes } from "../../../domain/workbench";
import type { Block } from "../../../shared/types/preset";
import { ICON, RAIL_ICON } from "./LayoutViewAssets";
import type { LayoutViewDeps, PendingTool, ThingInfo } from "./LayoutViewTypes";

/** Builds the mini model. */
export function buildMiniModel(
  deps: LayoutViewDeps,
  state: { now: Block | null; aim: Block | null; rows: Array<{ dsp: number; blocks: Block[] }> },
): { key: string; model: Array<Record<string, unknown>> } {
  const { now, aim, rows } = state;
  const model = rows.map((row) => ({
    dsp: row.dsp,
    blocks: row.blocks.map((block) => ({
      block,
      name: deps.blockFacts.title(block),
      pictures: deps.blockFacts.pictures(block),
      tint: deps.blockFacts.tint(block),
      enabled: !!block.enabled,
      on: sameBlock(block, now),
      tgt: sameBlock(block, aim),
    })),
  }));
  const key = JSON.stringify(
    model.map((row) =>
      row.blocks.map((block) => [
        block.block.id,
        block.block.model,
        block.block.slot,
        block.enabled,
        block.on,
        block.tgt,
      ]),
    ),
  );
  return { key, model };
}

/** Builds the tool card. */
export function buildToolCard(
  deps: LayoutViewDeps,
  things: Record<string, ThingInfo>,
  layout: string,
  half: string,
): PendingTool | null {
  const thing = things[half];
  if (!thing) return null;
  return {
    half,
    title: thing.title,
    line: thing.half,
    hint: thing.hint,
    icon: RAIL_ICON[thing.icon] || "",
    canExpand: (workbenchSizes(layout)[half] || []).includes("full"),
    demo: deps.demo,
    look: half === "look" && deps.server.look ? deps.lookService.buildModel() : null,
  };
}

/** Checks whether two values refer to the same block. */
function sameBlock(
  a: { dsp?: number; id?: string } | null | undefined,
  b: { dsp?: number; id?: string } | null | undefined,
): boolean {
  return !!a && !!b && a.dsp === b.dsp && a.id === b.id;
}

/** Builds the view header action. */
export function buildViewHeaderAction(
  things: Record<string, ThingInfo>,
  layout: string,
  full: string | null | undefined,
  sub?: string,
): { type: "view-header"; header: Record<string, unknown> | null } | null {
  if (!full) return { type: "view-header", header: null };
  const thing = things[full];
  if (!thing) return null;
  const more = (workbenchSizes(layout)[full] || []).length > 1;
  return {
    type: "view-header",
    header: {
      title: thing.title,
      sub: sub === undefined ? thing.sub : sub,
      canShrink: more,
      shrinkWords: thing.shrink || "",
      shrinkIcon: ICON.shrink,
      backIcon: ICON.back,
    },
  };
}
