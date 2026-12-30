// Inspector mode selection, endpoint view models and the picker's default target/filter setup.

import { sameBlock } from "../../../domain/workbench";
import type { Block } from "../../../shared/types/preset";
import type { CaptureFacts } from "./BlockFactsService";
import type {
  InspectorCatalog,
  InspectorEndpointModel,
  InspectorModel,
  InspectorPickerModel,
  InspectorState,
} from "../models";
import { buildBlockView } from "./InspectorBlockViews";
import { buildCategoryOf, buildRoom, endpointChoices, endpointNow, folderStereo } from "./InspectorLookups";
import type { PickChoices } from "./InspectorPickerModels";
import type { CatalogWithLists, InspectorPicking, InspectorViewContext, Lined, Replaced } from "./InspectorTypes";

export interface InspectorModelInput {
  block: Block | null;
  target: Block | null;
  layout: string;
  picking: InspectorPicking | false;
  panelTab: string;
  coming: boolean;
  ctx: InspectorViewContext;
  picker: (target: Block) => Record<string, unknown>;
  endpoint: (block: Block) => Record<string, unknown>;
}

/** Implements the `inspectorMode` helper in the inspector models module. */
function inspectorMode(input: InspectorModelInput): string {
  const { block, layout, picking, ctx } = input;
  if (picking && picking.empty && picking.adding) return "adding";
  if (picking && picking.endpoint) {
    if (block && ctx.blockFacts.isEnd(block)) return "endpoint";
    if (layout === "classicplus") return "edit";
    return block ? "block" : "empty";
  }
  if (layout === "classicplus") return "edit";
  if (picking && picking.empty) return "picker";
  if (!block) return "empty";
  return picking ? "picker" : "block";
}

/** Builds the inspector model. */
export function buildInspectorModel(input: InspectorModelInput): InspectorModel {
  const { block, target, layout, picking, ctx } = input;
  const mode = inspectorMode(input);
  return {
    mode,
    layout,
    panelTab: input.panelTab,
    block: target || null,
    realBlock: block || null,
    view: target && !(target as { isPlace?: boolean }).isPlace ? buildBlockView(target, ctx) : null,
    coming: input.coming,
    adding:
      picking && picking.empty && picking.adding
        ? {
            ...picking.adding,
            dsp: target?.dsp,
            lane: typeof target?.lane === "number" ? target.lane : undefined,
            place: typeof target?.place === "number" ? target.place : undefined,
          }
        : null,
    picker:
      (mode === "picker" || mode === "edit") && target
        ? (input.picker(target) as unknown as InspectorPickerModel)
        : null,
    endpoint: mode === "endpoint" && block ? (input.endpoint(block) as unknown as InspectorEndpointModel) : null,
    state: ctx.server.state as unknown as InspectorState | null,
    catalog: ctx.server.catalog as unknown as InspectorCatalog | null,
    dsp: ctx.server.dsp,
    costs: ctx.server.dspCosts,
  };
}

/** Builds the endpoint model. */
export function buildEndpointModel(
  block: Block,
  state: { lined: Lined | null; replaced: Replaced | null },
  ctx: InspectorViewContext,
): Record<string, unknown> {
  const choices = endpointChoices((ctx.server.catalog || {}) as CatalogWithLists, block);
  return {
    block: buildBlockView(block, ctx),
    input: block.id.startsWith("input"),
    side: block.id.startsWith("input") ? "Input" : "Output",
    choices: choices.map((choice) => ({
      ...choice,
      on: choice.route === endpointNow(block),
      selected: !!state.lined && sameBlock(state.lined, block) && state.lined.route === choice.route,
    })),
    lined:
      state.lined && sameBlock(state.lined, block) && state.lined.route !== undefined
        ? choices.find((choice) => choice.route === state.lined?.route) || null
        : null,
    replaced:
      state.replaced && sameBlock(state.replaced, block) && state.replaced.route !== undefined
        ? { was: state.replaced.was }
        : null,
  };
}

export interface InspectorPickState {
  pickedCategory: string;
  pickedTab: string;
  pickedKind: string;
  pickQuery: string;
  lastCategory: string;
}

/** Implements the `placeTargetOf` helper in the inspector models module. */
export function placeTargetOf(picking: InspectorPicking | false): Block {
  const current = picking || {};
  return {
    dsp: current.dsp ?? 0,
    id: "",
    model: "",
    enabled: true,
    isPlace: true,
    lane: current.lane,
    place: current.place,
  } as Block;
}

/** Sets the pick home. */
export function setPickHome(block: Block, tab: string, state: InspectorPickState, ctx: InspectorViewContext): void {
  state.pickQuery = "";
  const taken = ctx.blockFacts.isNam(block) ? ctx.blockFacts.capture(block) : null;
  state.pickedKind = taken && "gear" in taken ? ctx.blockFacts.namKind(taken) : "";
  state.pickedCategory = tab === "captures" || ctx.blockFacts.isNam(block) ? "" : buildCategoryOf(block, ctx);
  state.pickedTab = tab === "captures" || ctx.blockFacts.isNam(block) ? "all" : "";
}

/** Chooses the pick choices. */
export function choosePickChoices(block: Block, state: InspectorPickState, ctx: InspectorViewContext): PickChoices {
  const facts = ctx.blockFacts;
  const catalog = (ctx.server.catalog || {}) as CatalogWithLists;
  const lists = catalog.lists || [];
  const serverState = ctx.server.state;
  const captures = ((serverState?.captures as unknown[] | undefined) || []) as CaptureFacts[];
  if (state.pickedKind && !facts.namKinds().some((kind) => kind.name === state.pickedKind)) state.pickedKind = "";
  const group = lists.find((g) => g.name === state.pickedCategory);
  if (!group || state.pickedTab === "captures") state.pickedTab = "all";
  const folders = state.pickedTab === "all" ? [] : group?.folders || [];
  if (state.pickedTab !== "all" && !folders.some((folder) => folder.name === state.pickedTab)) {
    const own =
      folders.find(
        (folder) =>
          folder.models.includes(block.model as string) &&
          (!facts.stereoSwitch(block.model) || folderStereo(folder.name) === facts.stereoBlock(block)),
      ) || folders.find((folder) => folder.models.includes(block.model as string));
    state.pickedTab = own ? own.name : folders.length ? (folders[0]?.name as string) : "";
  }
  const mine =
    state.pickedTab === "all"
      ? captures.filter((capture) => !state.pickedKind || facts.namKind(capture) === state.pickedKind)
      : [];
  return {
    lists,
    captures,
    space: buildRoom(block, ctx),
    namCost: facts.costOf(catalog.nam?.[0] || ""),
    group,
    mine,
    folders,
  };
}
