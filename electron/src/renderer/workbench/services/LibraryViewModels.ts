// The library view's data model: tabs, active filters, slot filters and the library's own words.

import { workbenchLibraryWords } from "../../../domain/workbench";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import type { LibraryFilterState } from "./LibraryFilters";
import type { LibraryRow } from "./LibraryTypes";

const LIBRARY_WORDS = {
  empty: "No captures yet. Import .nam files, or find some on TONE3000.",
  none: "No capture matches.",
};

export interface LibraryViewInput {
  filters: LibraryFilterState;
  rows: LibraryRow[];
  all: LibraryRow[];
  library: ServerSnapshot["library"];
  state: ServerSnapshot["state"];
  catalog: ServerSnapshot["catalog"];
  floor: unknown;
  session: unknown;
  usage: unknown;
  previews: unknown;
  demo: boolean;
}

/** Implements the `libraryTabs` helper in the library view models module. */
function libraryTabs(demo: boolean): Array<{ key: string; label: string }> {
  const entries: [string, string][] = [
    ["captures", "Captures"],
    ["slots", demo ? "Demo slots" : "Floor slots"],
  ];
  return entries.map(([key, label]) => ({ key, label }));
}

/** Returns the library filter view. */
function libraryFilterView(filters: LibraryFilterState): Record<string, unknown> {
  return {
    where: filters.where,
    gear: filters.gear,
    instrument: filters.instrument,
    query: filters.queryText,
    sort: filters.sort,
    layout: filters.layout,
  };
}

/** Returns the slot view. */
function slotView(filters: LibraryFilterState): Record<string, unknown> {
  return {
    filter: filters.slotFilter,
    query: filters.slotQueryText,
    selected: filters.slotSelected,
    checked: [...filters.slotChecked],
  };
}

/** Builds the library data. */
export function buildLibraryData(input: LibraryViewInput): Record<string, unknown> {
  const { filters, rows, all } = input;
  const said = input.library
    ? workbenchLibraryWords(input.library, all.length, rows.length, LIBRARY_WORDS)
    : { trouble: "", empty: "", none: "" };
  return {
    tab: filters.tab,
    tabs: libraryTabs(input.demo),
    library: input.library,
    state: input.state,
    catalog: input.catalog,
    rows,
    all,
    selected: filters.selected,
    filter: libraryFilterView(filters),
    slot: slotView(filters),
    floorStatus: input.floor,
    session: input.session,
    usage: input.usage,
    previews: input.previews,
    demo: input.demo,
    words: said,
  };
}
