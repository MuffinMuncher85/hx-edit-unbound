// Visible-row select-all for the Floor slots list. The result is derived from the current filter and query plus the
// rows the view is showing, never from a cached inventory or the subset currently checked.

import type { LibrarySlotView } from "../components/views/library/libraryTypes";
import { slotShow } from "../components/views/library/librarySlotFilters";

export interface FloorSlotsQuery {
  filter: string;
  query: string;
}

/** Returns the rows the slots list actually renders for the current filter and search text. */
export function visibleFloorSlots(rows: readonly LibrarySlotView[], state: FloorSlotsQuery): LibrarySlotView[] {
  const query = state.query.trim().toLowerCase();
  const show = slotShow(state.filter === "free" ? "all" : state.filter);
  return rows.filter(
    (row) =>
      state.filter !== "free" &&
      (!query || row.name.toLowerCase().includes(query) || String(row.slot) === query) &&
      show(row),
  );
}

/** Selects every visible row that the clear action can target; the loaded preset's own slots stay protected. */
export function selectAllVisibleSlots(rows: readonly LibrarySlotView[], state: FloorSlotsQuery): number[] {
  return visibleFloorSlots(rows, state)
    .filter((row) => !row.here)
    .map((row) => row.slot);
}
