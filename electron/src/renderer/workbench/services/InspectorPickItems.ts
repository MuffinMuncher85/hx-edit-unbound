// Inspector picker item lists: capture groups and filtered model symbols.

import type { Block } from "../../../shared/types/preset";
import type { BlockFactsService, CaptureFacts } from "./BlockFactsService";
import type { CatalogListFolder, CatalogListGroup, CatalogWithLists, InspectorViewContext } from "./InspectorTypes";
import { folderStereo } from "./InspectorLookups";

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

/** Implements the `capturePickItems` helper in the inspector pick items module. */
function capturePickItems(
  s: PickItemsSource,
  state: PickItemsState,
  facts: BlockFactsService,
  query: string,
): Array<Record<string, unknown>> {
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

/** Implements the `modelPickItems` helper in the inspector pick items module. */
function modelPickItems(
  s: PickItemsSource,
  state: PickItemsState,
  catalog: CatalogWithLists,
  query: string,
): Array<Record<string, unknown>> {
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

/** Builds the pick items. */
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
    return capturePickItems(s, state, facts, query);
  }
  return modelPickItems(s, state, catalog, query);
}
