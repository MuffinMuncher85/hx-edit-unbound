// Inspector block and route views: lane routing choices, split types and the block card's display facts.

import type { Block } from "../../../shared/types/preset";
import type { BlockFactsService, CaptureFacts } from "./BlockFactsService";
import type { InspectorViewContext } from "./InspectorTypes";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import type { InspectorBlockView, InspectorTaken } from "../models";

type State = ServerSnapshot["state"];

const SPLIT_TYPES: [string, string][] = [
  ["Y", "HD2_AppDSPFlowSplitY"],
  ["A/B", "HD2_AppDSPFlowSplitAB"],
  ["Crossover", "HD2_AppDSPFlowSplitXOver"],
  ["Dynamic", "HD2_AppDSPFlowSplitDyn"],
];

/** Implements the `routeChoice` helper in the inspector block views module. */
export function routeChoice(state: State, block: Block): { label: string; hint: string } | null {
  const word = state && Array.isArray(state.topology) ? (state.topology as unknown[])[block.dsp] : null;
  if (typeof word !== "string" || !word.includes("B")) return null;
  const choices: Record<string, { label: string; hint: string } | false | null | undefined> = {
    split: word.startsWith("S") && {
      label: "Give lane B its own input",
      hint: "Lane B takes its own input instead of splitting off lane A (HX Edit's Create Input).",
    },
    join: word.endsWith("J") && {
      label: "Give lane B its own output",
      hint: "Lane B goes to its own output instead of mixing back into lane A.",
    },
    inputB: !word.startsWith("S") && {
      label: "Put the split back",
      hint: "Lane B splits off lane A again instead of taking its own input.",
    },
    outputB: !word.endsWith("J") && {
      label: "Put the mixer back",
      hint: "Lane B mixes back into lane A again instead of going to its own output.",
    },
  };
  return choices[block.id] || null;
}

/** Returns the taken view. */
function takenView(block: Block, facts: BlockFactsService, taken: CaptureFacts | null): InspectorTaken | null {
  if (!taken) return null;
  return {
    slot: block.slot,
    name: taken.name,
    gear: taken.gear,
    icon: taken.icon,
    kind: "gear" in taken ? facts.namKind(taken) : "Not in the NAM library",
    urls: facts.captureUrls(taken),
  };
}

/** Splits the types. */
function splitTypes(block: Block): Array<{ label: string; symbol: string; on: boolean }> | null {
  return block.id === "split"
    ? SPLIT_TYPES.map(([label, symbol]) => ({ label, symbol, on: block.model === symbol }))
    : null;
}

/** Implements the `dspShare` helper in the inspector block views module. */
function dspShare(view: { used?: number; budget?: number } | undefined): number | null {
  return view && typeof view.used === "number" && view.budget ? Math.round((100 * view.used) / view.budget) : null;
}

/** Builds the block view. */
export function buildBlockView(block: Block, ctx: InspectorViewContext): InspectorBlockView | null {
  if (!block) return null;
  const facts = ctx.blockFacts;
  const model = facts.model(block);
  const taken = facts.capture(block);
  const end = facts.isEnd(block);
  const cost = facts.isChain(block) ? facts.costOf(facts.costKey(block), facts.stereoBlock(block)) : null;
  const view = (ctx.server.dsp && ctx.server.dsp[block.dsp]) as { used?: number; budget?: number } | undefined;
  const budget = view && view.budget ? view.budget : 75;
  const route = routeChoice(ctx.server.state, block);
  return {
    block,
    name: facts.title(block),
    status: facts.blockStatus(block),
    pictures: facts.pictures(block),
    tint: facts.tint(block),
    kind: facts.kindOf(block),
    isChain: facts.isChain(block),
    isEnd: end,
    isNam: facts.isNam(block),
    isSplit: block.id === "split",
    isJoin: block.id === "join",
    bypass: !!model.bypass,
    enabled: !!block.enabled,
    engine: model.name,
    taken: takenView(block, facts, taken),
    costShare: cost != null && Number.isFinite(cost) && cost > 0 ? Math.round((100 * cost) / budget) : null,
    dspShare: dspShare(view),
    route: route ? { label: route.label, hint: route.hint } : null,
    splitTypes: splitTypes(block),
    isPlace: !!(block as { isPlace?: boolean }).isPlace,
    lane: typeof block.lane === "number" ? block.lane : undefined,
    place: typeof block.place === "number" ? block.place : undefined,
  };
}
