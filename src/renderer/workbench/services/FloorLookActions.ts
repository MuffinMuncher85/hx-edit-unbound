// Turns the look view's operations into the session's "look" asks.

import type { FloorLookContext, FloorLookOp } from "./FloorLookContext";
import { lookBlock, lookBlockKey, ownPictureId, presetRef } from "./FloorLookQueries";

/** Runs the look op. */
export function runLookOp(ctx: FloorLookContext, op: FloorLookOp | null | undefined): void {
  if (!op) return;
  if (op.kind === "scene") {
    runSceneOp(ctx, op);
    return;
  }
  if (op.kind === "picture") {
    runPictureOp(ctx, op);
    return;
  }
  runPresetOp(ctx, op);
}

/** Runs the scene op. */
function runSceneOp(ctx: FloorLookContext, op: FloorLookOp): void {
  if (op.scope === "block") {
    ctx.deps.ask("look", {
      scope: "block",
      preset: presetRef(ctx),
      key: lookBlockKey(ctx, lookBlock(ctx)),
      scene: op.name,
    });
    return;
  }
  if (op.scope === "preset") {
    ctx.deps.ask("look", { scope: "preset", preset: presetRef(ctx), scene: op.name });
    return;
  }
  if (op.scope === "default")
    ctx.deps.ask("look", {
      scope: "default",
      category: op.category === undefined ? ctx.state.kind : op.category,
      scene: op.name,
    });
}

/** Runs the picture op. */
function runPictureOp(ctx: FloorLookContext, op: FloorLookOp): void {
  const block = lookBlock(ctx);
  if (!block) return;
  ctx.deps.ask("look", {
    scope: "block",
    preset: presetRef(ctx),
    key: lookBlockKey(ctx, block),
    picture: op.id === null || op.id === undefined || op.id === ownPictureId(ctx, block) ? null : op.id,
  });
}

/** Runs the preset op. */
function runPresetOp(ctx: FloorLookContext, op: FloorLookOp): void {
  if (op.kind === "adoptPreset") {
    ctx.deps.ask("look", { scope: "preset", preset: presetRef(ctx), adopt: true });
    return;
  }
  if (op.kind === "clearPreset") {
    ctx.deps.ask("look", { scope: "preset", preset: presetRef(ctx), clear: true });
    return;
  }
  if (op.kind === "resetDefaults") {
    ctx.deps.ask("look", { scope: "default", reset: true });
    return;
  }
  if (op.kind === "saveLook") ctx.deps.ask("lookSave", { discard: true });
}
