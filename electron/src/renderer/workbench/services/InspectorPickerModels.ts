// The inspector picker view model: categories, tabs, choices and the lined/replaced markers.

import { sameBlock } from "../../../domain/workbench";
import type { Block } from "../../../shared/types/preset";
import type { BlockFactsService, CaptureFacts } from "./BlockFactsService";
import { buildBlockView } from "./InspectorBlockViews";
import { buildChoiceFacts } from "./InspectorChoiceFacts";
import { buildLinedItem, choiceKey, isLinedItem } from "./InspectorLookups";
import { buildPickItems } from "./InspectorPickItems";
import type {
  CatalogListFolder,
  CatalogListGroup,
  CatalogWithLists,
  InspectorPickItem,
  InspectorViewContext,
  Lined,
  PickSpace,
  Replaced,
} from "./InspectorTypes";

export interface PickChoices {
  lists: CatalogListGroup[];
  captures: CaptureFacts[];
  space: PickSpace | null;
  namCost: number;
  group?: CatalogListGroup;
  mine: CaptureFacts[];
  folders: CatalogListFolder[];
}

export interface PickerViewState {
  pickedCategory: string;
  pickedTab: string;
  pickedKind: string;
  pickQuery: string;
  lined: Lined | null;
  replaced: Replaced | null;
}

/** Returns the choice view. */
function choiceView(
  block: Block,
  space: PickSpace | null,
  item: InspectorPickItem,
  state: PickerViewState,
  ctx: InspectorViewContext,
): Record<string, unknown> {
  const facts = buildChoiceFacts(block, space, item, ctx);
  return {
    ...facts,
    item,
    key: choiceKey(item, ctx.blockFacts),
    selected: isLinedItem(state.lined, block, item, ctx.blockFacts),
  };
}

/** Implements the `pickerCategories` helper in the inspector picker models module. */
function pickerCategories(s: PickChoices, state: PickerViewState): Array<Record<string, unknown>> {
  return s.lists.map((group) => ({
    name: group.name,
    tint: (group.tint || []).join(" "),
    on: group.name === state.pickedCategory && state.pickedTab !== "all",
  }));
}

/** Implements the `pickerTabs` helper in the inspector picker models module. */
function pickerTabs(s: PickChoices, state: PickerViewState, facts: BlockFactsService): Array<Record<string, unknown>> {
  const kinds = facts.namKinds();
  if (state.pickedTab === "all") {
    return [
      { value: "", label: "All", count: s.captures.length, on: !state.pickedKind },
      ...kinds.map((kind) => ({
        value: kind.name,
        label: kind.name.replace(/^NAM /, ""),
        count: s.captures.filter((c) => facts.namKind(c) === kind.name).length,
        on: state.pickedKind === kind.name,
      })),
    ];
  }
  return s.folders.map((folder) => ({
    value: folder.name,
    label: folder.name || state.pickedCategory,
    count: folder.models.length,
    on: state.pickedTab === folder.name,
  }));
}

/** Implements the `pickerItems` helper in the inspector picker models module. */
function pickerItems(
  raw: Array<Record<string, unknown>>,
  block: Block,
  space: PickSpace | null,
  state: PickerViewState,
  ctx: InspectorViewContext,
): Array<Record<string, unknown>> {
  return raw.map((item) => {
    if ("h" in item) return { heading: item.h };
    if ("p" in item) return { note: item.p };
    return { choice: choiceView(block, space, item as InspectorPickItem, state, ctx) };
  });
}

/** Implements the `pickerLined` helper in the inspector picker models module. */
function pickerLined(
  block: Block,
  state: PickerViewState,
  ctx: InspectorViewContext,
  space: PickSpace | null,
): Record<string, unknown> | null {
  if (!state.lined || !sameBlock(state.lined, block)) return null;
  const item = buildLinedItem(state.lined, ctx.server.state, (ctx.server.catalog || {}) as CatalogWithLists);
  if (!item) return null;
  return choiceView(block, space, item, state, ctx);
}

/** Implements the `pickerSearchPlaceholder` helper in the inspector picker models module. */
function pickerSearchPlaceholder(state: PickerViewState): string {
  if (state.pickedTab === "all" && state.pickedKind) return state.pickedKind;
  if (state.pickedTab === "all") return "captures";
  return (state.pickedCategory || "models").toLowerCase();
}

/** Builds the picker model. */
export function buildPickerModel(
  block: Block,
  s: PickChoices,
  state: PickerViewState,
  ctx: InspectorViewContext,
): Record<string, unknown> {
  const facts = ctx.blockFacts;
  const raw = buildPickItems(block, s, state, ctx);
  const space = s.space;
  return {
    block: buildBlockView(block, ctx),
    space,
    categories: pickerCategories(s, state),
    captureCount: s.captures.length,
    captured: state.pickedTab === "all",
    tabs: pickerTabs(s, state, facts),
    query: state.pickQuery,
    pickedKind: state.pickedKind,
    pickedTab: state.pickedTab,
    items: pickerItems(raw, block, space, state, ctx),
    lined: pickerLined(block, state, ctx, space),
    replaced: state.replaced && sameBlock(state.replaced, block) ? { was: state.replaced.was } : null,
    canRemove: !(block as { isPlace?: boolean }).isPlace && facts.isChain(block),
    searchPlaceholder: pickerSearchPlaceholder(state),
  };
}
