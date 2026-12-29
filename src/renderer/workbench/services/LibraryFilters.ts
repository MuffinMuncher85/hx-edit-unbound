// The library's filter state: tab/row filters, sorting, selection and checked-slot hygiene.

import type { LibraryRow, LibrarySlotFact } from "./LibraryTypes";

export interface LibraryFilterState {
  tab: string;
  where: string;
  gear: string | null;
  instrument: string;
  query: string;
  queryText: string;
  sort: string;
  layout: string;
  selected: string;
  slotFilter: string;
  slotQuery: string;
  slotQueryText: string;
  slotSelected: number | null;
  slotChecked: Set<number>;
}

export interface LibraryFilterPatch {
  tab?: string;
  where?: string;
  gear?: string | null;
  instrument?: string;
  query?: string;
  sort?: string;
  layout?: string;
  selected?: string;
  slotFilter?: string;
  slotQuery?: string;
  slotSelected?: number | null;
  checked?: number[];
}

/** Creates the library filters. */
export function createLibraryFilters(): LibraryFilterState {
  return {
    tab: "captures",
    where: "all",
    gear: null,
    instrument: "",
    query: "",
    queryText: "",
    sort: "newest",
    layout: "pictures",
    selected: "",
    slotFilter: "all",
    slotQuery: "",
    slotQueryText: "",
    slotSelected: null,
    slotChecked: new Set<number>(),
  };
}

/** Applies the library filter. */
export function applyLibraryFilter(state: LibraryFilterState, patch: LibraryFilterPatch | null | undefined): void {
  if (!patch) return;
  if (patch.tab !== undefined) state.tab = patch.tab;
  if (patch.where !== undefined) state.where = patch.where;
  if (patch.gear !== undefined) state.gear = patch.gear;
  if (patch.instrument !== undefined) state.instrument = patch.instrument;
  if (patch.query !== undefined) {
    state.queryText = String(patch.query || "");
    state.query = state.queryText.trim().toLowerCase();
  }
  if (patch.sort !== undefined) state.sort = patch.sort;
  if (patch.layout !== undefined) state.layout = patch.layout;
  if (patch.selected !== undefined) state.selected = String(patch.selected);
  if (patch.slotFilter !== undefined) state.slotFilter = patch.slotFilter;
  if (patch.slotQuery !== undefined) {
    state.slotQueryText = String(patch.slotQuery || "");
    state.slotQuery = state.slotQueryText.trim().toLowerCase();
  }
  if (patch.slotSelected !== undefined) state.slotSelected = patch.slotSelected;
  if (patch.checked !== undefined) {
    state.slotChecked.clear();
    for (const slot of patch.checked) state.slotChecked.add(slot);
  }
}

/** Implements the `allLibraryRows` helper in the library filters module. */
export function allLibraryRows(library: unknown): LibraryRow[] {
  const rows = (library as { rows?: LibraryRow[] } | null)?.rows;
  return Array.isArray(rows) ? rows : [];
}

/** Implements the `libraryRows` helper in the library filters module. */
export function libraryRows(all: LibraryRow[], filters: LibraryFilterState): LibraryRow[] {
  const rows = all.filter(
    (row) =>
      (filters.where === "all" || (filters.where === "floor") === onFloor(row)) &&
      (filters.gear === null || row.gear === filters.gear) &&
      (!filters.instrument || row.instrument === filters.instrument || row.instrument === "any") &&
      (!filters.query || String(row.name).toLowerCase().includes(filters.query)),
  );
  /** Returns the by name. */
  const byName = (a: LibraryRow, b: LibraryRow): number => String(a.name || "").localeCompare(String(b.name || ""));
  const sorters: Record<string, (a: LibraryRow, b: LibraryRow) => number> = {
    /** Implements the `newest` helper in the library filters module. */
    newest: (a, b) => String(b.added).localeCompare(String(a.added)) || byName(a, b),
    name: byName,
    /** Implements the `kind` helper in the library filters module. */
    kind: (a, b) => String(a.gearLabel).localeCompare(String(b.gearLabel)) || byName(a, b),
    /** Implements the `slot` helper in the library filters module. */
    slot: (a, b) => ((a.irSlots || [])[0] || 999) - ((b.irSlots || [])[0] || 999) || byName(a, b),
  };
  const sorter = sorters[filters.sort] || sorters["newest"];
  return rows.sort(sorter as (a: LibraryRow, b: LibraryRow) => number);
}

/** Implements the `pruneChecked` helper in the library filters module. */
export function pruneChecked(filters: LibraryFilterState, facts: LibrarySlotFact[]): void {
  for (const slot of [...filters.slotChecked]) {
    if (!facts.some((row) => row.slot === slot && !row.here)) filters.slotChecked.delete(slot);
  }
}

/** Handles the floor event. */
function onFloor(row: LibraryRow): boolean {
  return (row.irSlots || []).length > 0;
}
