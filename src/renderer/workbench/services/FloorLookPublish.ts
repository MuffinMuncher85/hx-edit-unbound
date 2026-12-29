// Decides when the look view must be rebuilt and what the rebuild depends on.

import type { FloorLookContext } from "./FloorLookContext";
import { kindFor, presetKey } from "./FloorLookQueries";

/** Implements the `followLookBlock` helper in the floor look publish module. */
export function followLookBlock(ctx: FloorLookContext): void {
  const now = ctx.deps.blockFacts.current();
  const at = now ? now.dsp + ":" + now.id + ":" + now.model : "";
  if (at === ctx.state.followed) return;
  ctx.state.followed = at;
  ctx.state.part = "scene";
  ctx.state.find = "";
  if (now && ctx.deps.blockFacts.isChain(now) && ctx.deps.server.look) ctx.state.kind = kindFor(ctx, now);
}

/** Returns the look publish key. */
export function lookPublishKey(ctx: FloorLookContext, full: boolean, half: boolean): string {
  const state = ctx.deps.server.state;
  if (!state) return "";
  const captures = ((state.captures as unknown[] | undefined) || []) as Array<{ slot?: number; icon?: string }>;
  const now = ctx.deps.blockFacts.current();
  return JSON.stringify([
    full,
    half,
    ctx.state.scope,
    ctx.state.part,
    ctx.state.kind,
    ctx.state.find,
    ctx.deps.server.look,
    presetKey(ctx),
    state.preset && state.preset.name,
    state.blocks.map((block) => [block.dsp, block.id, block.model, block.slot]),
    now && [now.dsp, now.id],
    captures.map((capture) => [capture.slot, capture.icon]),
  ]);
}
