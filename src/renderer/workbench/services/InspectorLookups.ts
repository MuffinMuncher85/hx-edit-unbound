// Low-level inspector lookups: endpoint names, stereo/version facts, picker keys and DSP room.

import { sameBlock, workbenchName } from "../../../domain/workbench";
import type { Block } from "../../../shared/types/preset";
import type { BlockFactsService, CaptureFacts } from "./BlockFactsService";
import type {
  CatalogWithLists,
  EndpointChoice,
  InspectorPickItem,
  InspectorViewContext,
  Lined,
  PickSpace,
} from "./InspectorTypes";
import type { ServerSnapshot } from "./ServerSnapshotStore";

type State = ServerSnapshot["state"];

/** Implements the `folderStereo` helper in the inspector lookups module. */
export function folderStereo(name: string): boolean | null {
  return name === "Stereo" ? true : name === "Mono" ? false : null;
}

/** Implements the `endpointNow` helper in the inspector lookups module. */
export function endpointNow(block: Block): number | undefined {
  return block.id.startsWith("input") ? block.input : block.output;
}

/** Implements the `endpointChoices` helper in the inspector lookups module. */
export function endpointChoices(catalog: CatalogWithLists, block: Block): EndpointChoice[] {
  const input = block.id.startsWith("input");
  const list = (input ? catalog.inputs : catalog.outputs) || [];
  return list
    .map((name, route) => ({ route, name: workbenchName(list, route), full: String(name) }))
    .filter((choice) => input || block.dsp === 0 || ![2, 3, 4].includes(choice.route));
}

/** Implements the `itemVersion` helper in the inspector lookups module. */
export function itemVersion(blockFacts: BlockFactsService, item: InspectorPickItem): boolean | null {
  return item.stereo === undefined || !item.symbol || !blockFacts.stereoSwitch(item.symbol) ? null : item.stereo;
}

/** Returns the choice key. */
export function choiceKey(item: InspectorPickItem, blockFacts: BlockFactsService): string {
  const version = itemVersion(blockFacts, item);
  return item.symbol
    ? "m:" + item.symbol + (version === null ? "" : version ? ":stereo" : ":mono")
    : "c:" + String(item.capture?.slot);
}

/** Checks whether the value is a lined item. */
export function isLinedItem(
  lined: Lined | null,
  block: Block,
  item: InspectorPickItem,
  blockFacts: BlockFactsService,
): boolean {
  if (!lined || !sameBlock(lined, block)) return false;
  return item.symbol
    ? lined.symbol === item.symbol && (lined.stereo ?? null) === itemVersion(blockFacts, item)
    : !!item.capture && lined.slot === item.capture.slot;
}

/** Builds the lined item. */
export function buildLinedItem(lined: Lined | null, state: State, catalog: CatalogWithLists): InspectorPickItem | null {
  if (!lined) return null;
  if (lined.symbol) {
    if (!catalog.models?.[lined.symbol]) return null;
    return lined.stereo === null || lined.stereo === undefined
      ? { symbol: lined.symbol }
      : { symbol: lined.symbol, stereo: lined.stereo };
  }
  const captures = ((state?.captures as unknown[] | undefined) || []) as CaptureFacts[];
  const capture = captures.find((entry) => entry.slot === lined.slot);
  return capture ? { capture } : null;
}

/** Builds the category of. */
export function buildCategoryOf(block: Block, ctx: InspectorViewContext): string {
  if (ctx.blockFacts.isNam(block)) return "";
  const name = ctx.blockFacts.model(block).category;
  const lists = ((ctx.server.catalog || {}) as CatalogWithLists).lists || [];
  return lists.some((group) => group.name === name) ? String(name) : String((lists[0] || {}).name || "");
}

/** Builds the room. */
export function buildRoom(block: Block, ctx: InspectorViewContext): PickSpace | null {
  const view = (ctx.server.dsp && ctx.server.dsp[block.dsp]) as { used?: number; budget?: number } | undefined;
  if (!view || typeof view.used !== "number" || typeof view.budget !== "number") return null;
  return {
    left:
      view.budget -
      view.used +
      (ctx.blockFacts.costOf(ctx.blockFacts.costKey(block), ctx.blockFacts.stereoBlock(block)) || 0),
    budget: view.budget,
  };
}
