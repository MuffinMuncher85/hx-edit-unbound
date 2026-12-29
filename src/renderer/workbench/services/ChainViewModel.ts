// The chain board's view model: sizes, placed tiles, split/join notes and the TONE3000 preview overlay.

import { workbenchMixNote, workbenchNodeGaps, workbenchSplitNote } from "../../../domain/workbench";
import type { ChainPath } from "../../../domain/workbench/chain/chain";
import type { Block } from "../../../shared/types/preset";
import type { ChainServiceDeps, ChainSizes } from "./ChainService";

export interface ChainModelInput {
  deps: ChainServiceDeps;
  sizes: ChainSizes;
  paths: ChainPath[];
  width: number;
  now: Block | { dsp: number; id: string } | null;
}

/** Returns the chain tile view. */
function chainTileView(deps: ChainServiceDeps, block: Block): Record<string, unknown> {
  const view = deps.getBlockView(block) || {};
  const stage = deps.getLayout() === "stage";
  return {
    ...view,
    pictures: stage ? deps.stage.pictures(block) : deps.blockFacts.pictures(block),
    gear: stage ? deps.stage.gearClass(block) : null,
  };
}

/** Implements the `chainSplitFormat` helper in the chain view model module. */
export function chainSplitFormat(deps: ChainServiceDeps, split: Block): (key: string, value: unknown) => string {
  const model = deps.blockFacts.model(split);
  const params = (Array.isArray(model.params) ? model.params : []) as Array<{ id?: string }>;
  return (key, value) => {
    const param = params.find((item) => item.id === key);
    return param ? deps.getShown(param, value) : String(value);
  };
}

/** Returns the chain endpoint view. */
function chainEndpointView(
  deps: ChainServiceDeps,
  end: { block: Block; name: string } | null,
): Record<string, unknown> | null {
  return end ? { name: end.name, view: chainTileView(deps, end.block) } : null;
}

/** Returns the chain path view. */
function chainPathView(deps: ChainServiceDeps, path: ChainPath): Record<string, unknown> {
  return {
    ...path,
    a: path.a.map((block) => (block ? chainTileView(deps, block) : null)),
    b: path.b ? path.b.map((block) => (block ? chainTileView(deps, block) : null)) : null,
    input: chainEndpointView(deps, path.input),
    output: chainEndpointView(deps, path.output),
    inputB: chainEndpointView(deps, path.inputB),
    outputB: chainEndpointView(deps, path.outputB),
    split: path.split
      ? {
          ...chainTileView(deps, path.split),
          note: workbenchSplitNote(path.split, chainSplitFormat(deps, path.split)),
          gaps: workbenchNodeGaps(path, "split"),
        }
      : null,
    join: path.join
      ? {
          ...chainTileView(deps, path.join),
          note: workbenchMixNote(path.join),
          gaps: workbenchNodeGaps(path, "join"),
        }
      : null,
  };
}

/** Returns the chain preview view. */
function chainPreviewView(
  deps: ChainServiceDeps,
  preview: ReturnType<ChainServiceDeps["tone3000"]["previewNow"]>,
): Record<string, unknown> | null {
  if (!preview) return null;
  return {
    tone: preview.tone,
    blockKey: preview.block ? preview.block.dsp + "|" + preview.block.id : null,
    kept: preview.kept,
    trial: preview.trial,
    free: preview.free,
    blockName: preview.block ? deps.blockFacts.title(preview.block) : "",
    blockDsp: preview.block ? preview.block.dsp : null,
  };
}

/** Returns the chain stage view. */
function chainStageView(deps: ChainServiceDeps, layout: string): Record<string, unknown> | null {
  return layout === "stage"
    ? { name: deps.server.state ? deps.stage.sceneName() : "", pinned: deps.stage.pinned() }
    : null;
}

/** Implements the `dspShare` helper in the chain view model module. */
function dspShare(deps: ChainServiceDeps, index: number): { share: number; level: string } | null {
  const view =
    deps.server.dsp && (deps.server.dsp[index] as { used?: number; budget?: number; level?: string } | undefined);
  return view && typeof view.used === "number" && view.budget
    ? { share: Math.round((100 * view.used) / view.budget), level: view.level || "" }
    : null;
}

/** Builds the chain model. */
export function buildChainModel(input: ChainModelInput): Record<string, unknown> {
  const { deps, sizes, paths, width, now } = input;
  const layout = deps.getLayout();
  const nowKey = now ? now.dsp + "|" + now.id : null;
  const preview = deps.tone3000.previewNow();
  const picking = deps.getPicking();
  return {
    layout,
    width,
    sizes: {
      YA: sizes.YA,
      YB: sizes.YB,
      TILE_H: sizes.TILE_H,
      TILE_TOP: sizes.TILE_TOP,
      TILE_W: sizes.TILE_W,
      TAG: sizes.TAG,
    },
    nowKey,
    preview: chainPreviewView(deps, preview),
    stage: chainStageView(deps, layout),
    dsp: [dspShare(deps, 0), dspShare(deps, 1)],
    pickingPlace: picking && picking.empty ? { dsp: picking.dsp, lane: picking.lane, place: picking.place } : null,
    paths: paths.map((path) => chainPathView(deps, path)),
  };
}
