// Inspector choice facts: how a model or capture choice reads in the picker (name, tint, room, in-use).

import type { Block } from "../../../shared/types/preset";
import { NAM_TINT, NEUTRAL } from "./BlockFactsService";
import type { BlockFactsService, CaptureFacts, ModelFacts } from "./BlockFactsService";
import type { CatalogWithLists, InspectorPickItem, InspectorViewContext, PickSpace } from "./InspectorTypes";
import { itemVersion } from "./InspectorLookups";
import { firmwareOperationView } from "./FirmwareOperationService";
import { namBlockPickBlocker } from "./NamBlockPickerService";

/** Returns the share text. */
function shareText(space: PickSpace | null, cost: number): string {
  return space && Number.isFinite(cost) ? Math.round((100 * cost) / space.budget) + "%" : "";
}

/** Implements the `needNote` helper in the inspector choice facts module. */
function needNote(block: Block, space: PickSpace | null, need: number): string {
  return (
    "HX Edit needs " +
    shareText(space, need) +
    " of DSP " +
    (block.dsp + 1) +
    " free for it, " +
    Math.max(0, Math.round((100 * (space?.left || 0)) / (space?.budget || 1))) +
    "% is free"
  );
}

/** Builds the picker card's words, keeping the unavailable reason distinct from a full-DSP reason. */
function symbolWords(name: string, stereo: boolean, unavailable: boolean, full: boolean, why: string): string {
  return (
    name + (stereo ? " (stereo)" : "") + (unavailable ? ": " + why : full ? ": not enough room (" + why + ")" : "")
  );
}

/** Implements the `symbolChoiceFacts` helper in the inspector choice facts module. */
function symbolChoiceFacts(
  block: Block,
  space: PickSpace | null,
  item: InspectorPickItem,
  facts: BlockFactsService,
  catalog: CatalogWithLists,
): Record<string, unknown> {
  const symbol = item.symbol as string;
  const version = itemVersion(facts, item);
  const stereo = version === null ? facts.stereoBlock(block) && symbol === block.model : version;
  const model = catalog.models?.[symbol] as ModelFacts | undefined;
  const cost = facts.costOf(symbol, stereo);
  const need = facts.admitOf(symbol, stereo);
  const inUse = symbol === block.model && (version === null || version === facts.stereoBlock(block));
  const full = !inUse && !!space && Number.isFinite(need) && need > space.left + 1e-6;
  const unavailableWhy = namBlockPickBlocker(firmwareOperationView.capabilitySnapshot(), symbol);
  const unavailable = !inUse && !!unavailableWhy;
  const name = String(model?.name || symbol);
  const share = shareText(space, cost);
  const why = unavailable ? (unavailableWhy ?? "") : full ? needNote(block, space, need) : "";
  const words = symbolWords(name, stereo && facts.stereoSwitch(symbol), unavailable, full, why);
  return {
    pics: model?.pictures || [],
    tintOf: model?.tint || NEUTRAL,
    name,
    mark: inUse ? "in use" : share,
    inUse,
    full,
    ...(unavailable ? { unavailable: true } : {}),
    words,
    share,
    why,
  };
}

/** Implements the `captureChoiceFacts` helper in the inspector choice facts module. */
function captureChoiceFacts(
  block: Block,
  space: PickSpace | null,
  item: InspectorPickItem,
  facts: BlockFactsService,
  catalog: CatalogWithLists,
): Record<string, unknown> {
  const capture = item.capture as CaptureFacts;
  const cost = facts.isNam(block) ? 0 : facts.costOf(facts.captureKey(capture));
  const need = facts.isNam(block) ? 0 : facts.admitOf(catalog.nam?.[0] || "");
  const inUse = facts.isNam(block) && block.slot === capture.slot;
  const full = !inUse && !!space && Number.isFinite(need) && need > (space as PickSpace).left + 1e-6;
  const name = String(capture.name || "");
  const share = facts.isNam(block) ? "" : shareText(space, cost);
  const why = full ? needNote(block, space, need) : "";
  const words =
    name +
    " (" +
    facts.namKind(capture) +
    ", IR slot " +
    String(capture.slot) +
    ")" +
    (full ? ": not enough room (" + why + ")" : "");
  return {
    pics: facts.captureUrls(capture),
    tintOf: NAM_TINT,
    name,
    mark: inUse ? "in use" : facts.isNam(block) ? "slot " + String(capture.slot) : share,
    inUse,
    full,
    words,
    share,
    why,
  };
}

/** Builds the choice facts. */
export function buildChoiceFacts(
  block: Block,
  space: PickSpace | null,
  item: InspectorPickItem,
  ctx: InspectorViewContext,
): Record<string, unknown> {
  const facts = ctx.blockFacts;
  const catalog = (ctx.server.catalog || {}) as CatalogWithLists;
  return item.symbol
    ? symbolChoiceFacts(block, space, item, facts, catalog)
    : captureChoiceFacts(block, space, item, facts, catalog);
}
