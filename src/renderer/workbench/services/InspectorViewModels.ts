// Pure view-model builders for the inspector: block, picker and endpoint views plus the choice display facts.

import { sameBlock, workbenchName } from "../../../domain/workbench";
import type { Block } from "../../../shared/types/preset";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import type { BlockFactsService, CaptureFacts, ModelFacts } from "./BlockFactsService";
import { NAM_TINT, NEUTRAL } from "./BlockFactsService";
import type {
  CatalogListFolder,
  CatalogListGroup,
  CatalogWithLists,
  EndpointChoice,
  InspectorPickItem,
  InspectorPicking,
  InspectorViewContext,
  Lined,
  PickSpace,
  Replaced,
} from "./InspectorTypes";

type State = ServerSnapshot["state"];

const SPLIT_TYPES: [string, string][] = [
  ["Y", "HD2_AppDSPFlowSplitY"],
  ["A/B", "HD2_AppDSPFlowSplitAB"],
  ["Crossover", "HD2_AppDSPFlowSplitXOver"],
  ["Dynamic", "HD2_AppDSPFlowSplitDyn"],
];

export function folderStereo(name: string): boolean | null {
  return name === "Stereo" ? true : name === "Mono" ? false : null;
}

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

export function endpointNow(block: Block): number | undefined {
  return block.id.startsWith("input") ? block.input : block.output;
}

export function endpointChoices(catalog: CatalogWithLists, block: Block): EndpointChoice[] {
  const input = block.id.startsWith("input");
  const list = (input ? catalog.inputs : catalog.outputs) || [];
  return list
    .map((name, route) => ({ route, name: workbenchName(list, route), full: String(name) }))
    .filter((choice) => input || block.dsp === 0 || ![2, 3, 4].includes(choice.route));
}

export function itemVersion(blockFacts: BlockFactsService, item: InspectorPickItem): boolean | null {
  return item.stereo === undefined || !item.symbol || !blockFacts.stereoSwitch(item.symbol) ? null : item.stereo;
}

export function buildBlockView(block: Block, ctx: InspectorViewContext): Record<string, unknown> | null {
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
    taken: taken
      ? {
          slot: block.slot,
          name: taken.name,
          gear: taken.gear,
          icon: taken.icon,
          kind: "gear" in taken ? facts.namKind(taken) : "Not in the NAM library",
          urls: facts.captureUrls(taken),
        }
      : null,
    costShare: cost != null && Number.isFinite(cost) && cost > 0 ? Math.round((100 * cost) / budget) : null,
    dspShare: view && typeof view.used === "number" && view.budget ? Math.round((100 * view.used) / view.budget) : null,
    route: route ? { label: route.label, hint: route.hint } : null,
    splitTypes:
      block.id === "split"
        ? SPLIT_TYPES.map(([label, symbol]) => ({ label, symbol, on: block.model === symbol }))
        : null,
    isPlace: !!(block as { isPlace?: boolean }).isPlace,
    lane: block.lane,
    place: block.place,
  };
}

export function buildChoiceFacts(
  block: Block,
  space: PickSpace | null,
  item: InspectorPickItem,
  ctx: InspectorViewContext,
): Record<string, unknown> {
  const facts = ctx.blockFacts;
  const catalog = (ctx.server.catalog || {}) as CatalogWithLists;
  const costText = (cost: number): string =>
    space && Number.isFinite(cost) ? Math.round((100 * cost) / space.budget) + "%" : "";
  const needs = (need: number): string =>
    "HX Edit needs " +
    costText(need) +
    " of DSP " +
    (block.dsp + 1) +
    " free for it, " +
    Math.max(0, Math.round((100 * (space?.left || 0)) / (space?.budget || 1))) +
    "% is free";
  let pics: string[];
  let tintOf: number[];
  let name: string;
  let mark: string;
  let inUse: boolean;
  let full: boolean;
  let words: string;
  let share: string;
  let why = "";
  if (item.symbol) {
    const version = itemVersion(facts, item);
    const stereo = version === null ? facts.stereoBlock(block) && item.symbol === block.model : version;
    const model = catalog.models?.[item.symbol] as ModelFacts | undefined;
    const cost = facts.costOf(item.symbol, stereo);
    const need = facts.admitOf(item.symbol, stereo);
    inUse = item.symbol === block.model && (version === null || version === facts.stereoBlock(block));
    full = !inUse && !!space && Number.isFinite(need) && need > space.left + 1e-6;
    pics = model?.pictures || [];
    tintOf = model?.tint || NEUTRAL;
    name = String(model?.name || item.symbol);
    share = costText(cost);
    mark = inUse ? "in use" : share;
    if (full) why = needs(need);
    words =
      name +
      (stereo && facts.stereoSwitch(item.symbol) ? " (stereo)" : "") +
      (full ? ": not enough room (" + why + ")" : "");
  } else {
    const capture = item.capture as CaptureFacts;
    const cost = facts.isNam(block) ? 0 : facts.costOf(facts.captureKey(capture));
    const need = facts.isNam(block) ? 0 : facts.admitOf(catalog.nam?.[0] || "");
    inUse = facts.isNam(block) && block.slot === capture.slot;
    full = !inUse && !!space && Number.isFinite(need) && need > (space as PickSpace).left + 1e-6;
    pics = facts.captureUrls(capture);
    tintOf = NAM_TINT;
    name = String(capture.name || "");
    share = facts.isNam(block) ? "" : costText(cost);
    mark = inUse ? "in use" : facts.isNam(block) ? "slot " + String(capture.slot) : share;
    if (full) why = needs(need);
    words =
      name +
      " (" +
      facts.namKind(capture) +
      ", IR slot " +
      String(capture.slot) +
      ")" +
      (full ? ": not enough room (" + why + ")" : "");
  }
  return { pics, tintOf, name, mark, inUse, full, words, share, why };
}

export function choiceKey(item: InspectorPickItem, blockFacts: BlockFactsService): string {
  const version = itemVersion(blockFacts, item);
  return item.symbol
    ? "m:" + item.symbol + (version === null ? "" : version ? ":stereo" : ":mono")
    : "c:" + String(item.capture?.slot);
}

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

export interface PickItemsSource {
  lists: CatalogListGroup[];
  captures: CaptureFacts[];
  mine: CaptureFacts[];
  folders: CatalogListFolder[];
}

export interface PickItemsState {
  pickedTab: string;
  pickedKind: string;
  pickQuery: string;
}

export function buildPickItems(
  block: Block,
  s: PickItemsSource,
  state: PickItemsState,
  ctx: InspectorViewContext,
): Array<Record<string, unknown>> {
  const facts = ctx.blockFacts;
  const catalog = (ctx.server.catalog || {}) as CatalogWithLists;
  const query = state.pickQuery.trim().toLowerCase();
  if (state.pickedTab === "captures" || state.pickedTab === "all") {
    const list = s.mine.filter(
      (capture) =>
        !query ||
        String(capture.name || "")
          .toLowerCase()
          .includes(query),
    );
    if (!list.length) {
      return [
        {
          p: s.mine.length
            ? "No capture here matches."
            : "No " +
              (state.pickedTab === "all" && state.pickedKind ? state.pickedKind + " " : "") +
              "capture on the Floor yet. Put one there from the NAM library.",
        },
      ];
    }
    if (state.pickedTab === "all" && !state.pickedKind && !query) {
      return facts.namKinds().flatMap((kind) => {
        const these = list.filter((capture) => facts.namKind(capture) === kind.name);
        return these.length ? [{ h: kind.name }, ...these.map((capture) => ({ capture }))] : [];
      });
    }
    return list.map((capture) => ({ capture }));
  }
  const folder = s.folders.find((entry) => entry.name === state.pickedTab);
  const models = catalog.models || {};
  const symbols = query
    ? s.lists
        .flatMap((group) => group.folders.flatMap((entry) => entry.models))
        .filter(
          (symbol, index, all) =>
            all.indexOf(symbol) === index &&
            String(models[symbol]?.name || "")
              .toLowerCase()
              .includes(query),
        )
    : folder
      ? folder.models
      : [];
  if (!symbols.length) return [{ p: "Nothing matches that search." }];
  const version = folder ? folderStereo(folder.name) : null;
  return symbols.slice(0, 240).map((symbol) => (version === null ? { symbol } : { symbol, stereo: version }));
}

export function buildCategoryOf(block: Block, ctx: InspectorViewContext): string {
  if (ctx.blockFacts.isNam(block)) return "";
  const name = ctx.blockFacts.model(block).category;
  const lists = ((ctx.server.catalog || {}) as CatalogWithLists).lists || [];
  return lists.some((group) => group.name === name) ? String(name) : String((lists[0] || {}).name || "");
}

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

export function buildPickerModel(
  block: Block,
  s: PickChoices,
  state: PickerViewState,
  ctx: InspectorViewContext,
): Record<string, unknown> {
  const facts = ctx.blockFacts;
  const raw = buildPickItems(block, s, state, ctx);
  const space = s.space;
  const kinds = facts.namKinds();
  return {
    block: buildBlockView(block, ctx),
    space,
    categories: s.lists.map((group) => ({
      name: group.name,
      tint: (group.tint || []).join(" "),
      on: group.name === state.pickedCategory && state.pickedTab !== "all",
    })),
    captureCount: s.captures.length,
    captured: state.pickedTab === "all",
    tabs:
      state.pickedTab === "all"
        ? [
            { value: "", label: "All", count: s.captures.length, on: !state.pickedKind },
            ...kinds.map((kind) => ({
              value: kind.name,
              label: kind.name.replace(/^NAM /, ""),
              count: s.captures.filter((c) => facts.namKind(c) === kind.name).length,
              on: state.pickedKind === kind.name,
            })),
          ]
        : s.folders.map((folder) => ({
            value: folder.name,
            label: folder.name || state.pickedCategory,
            count: folder.models.length,
            on: state.pickedTab === folder.name,
          })),
    query: state.pickQuery,
    pickedKind: state.pickedKind,
    pickedTab: state.pickedTab,
    items: raw.map((item) => {
      if ("h" in item) return { heading: item.h };
      if ("p" in item) return { note: item.p };
      return { choice: choiceView(block, space, item as InspectorPickItem, state, ctx) };
    }),
    lined:
      state.lined &&
      sameBlock(state.lined, block) &&
      buildLinedItem(state.lined, ctx.server.state, (ctx.server.catalog || {}) as CatalogWithLists)
        ? choiceView(
            block,
            space,
            buildLinedItem(
              state.lined,
              ctx.server.state,
              (ctx.server.catalog || {}) as CatalogWithLists,
            ) as InspectorPickItem,
            state,
            ctx,
          )
        : null,
    replaced: state.replaced && sameBlock(state.replaced, block) ? { was: state.replaced.was } : null,
    canRemove: !(block as { isPlace?: boolean }).isPlace && facts.isChain(block),
    searchPlaceholder:
      state.pickedTab === "all" && state.pickedKind
        ? state.pickedKind
        : state.pickedTab === "all"
          ? "captures"
          : (state.pickedCategory || "models").toLowerCase(),
  };
}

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

export function buildInspectorModel(input: InspectorModelInput): Record<string, unknown> {
  const { block, target, layout, picking, ctx } = input;
  let mode: string;
  if (picking && picking.empty && picking.adding) mode = "adding";
  else if (picking && picking.endpoint)
    mode =
      block && ctx.blockFacts.isEnd(block) ? "endpoint" : layout === "classicplus" ? "edit" : block ? "block" : "empty";
  else if (layout === "classicplus") mode = "edit";
  else if (picking && picking.empty) mode = "picker";
  else if (!block) mode = "empty";
  else if (picking) mode = "picker";
  else mode = "block";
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
            lane: (target as Block | null)?.lane,
            place: (target as Block | null)?.place,
          }
        : null,
    picker: (mode === "picker" || mode === "edit") && target ? input.picker(target) : null,
    endpoint: mode === "endpoint" && block ? input.endpoint(block) : null,
    state: ctx.server.state,
    catalog: ctx.server.catalog,
    dsp: ctx.server.dsp,
    costs: ctx.server.dspCosts,
  };
}

export interface InspectorPickState {
  pickedCategory: string;
  pickedTab: string;
  pickedKind: string;
  pickQuery: string;
  lastCategory: string;
}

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

export function setPickHome(block: Block, tab: string, state: InspectorPickState, ctx: InspectorViewContext): void {
  state.pickQuery = "";
  const taken = ctx.blockFacts.isNam(block) ? ctx.blockFacts.capture(block) : null;
  state.pickedKind = taken && "gear" in taken ? ctx.blockFacts.namKind(taken) : "";
  state.pickedCategory = tab === "captures" || ctx.blockFacts.isNam(block) ? "" : buildCategoryOf(block, ctx);
  state.pickedTab = tab === "captures" || ctx.blockFacts.isNam(block) ? "all" : "";
}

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
