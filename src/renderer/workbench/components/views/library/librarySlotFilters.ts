// The library view's Floor slots tab filter definitions and matching rules.

import { workbenchUnusedVersions } from "../../../../../domain/workbench";
import type { LibrarySlotView } from "./libraryTypes";

export const FILTER_KEYS = ["all", "captures", "irs", "free", "here", "none", "spare"] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export const FILTER_LABELS: Record<FilterKey, string> = {
  all: "In use",
  captures: "Captures",
  irs: "IRs",
  free: "Free",
  here: "This preset",
  none: "None found",
  spare: "Unused versions",
};
type SlotShow = (row: LibrarySlotView) => boolean;
export const SHOWS: Record<FilterKey, SlotShow> = {
  /** Implements the `all` helper in the library slot filters module. */
  all: () => true,
  /** Implements the `captures` helper in the library slot filters module. */
  captures: (row) => row.kind === "capture",
  /** Implements the `irs` helper in the library slot filters module. */
  irs: (row) => row.kind === "ir",
  /** Implements the `free` helper in the library slot filters module. */
  free: () => false,
  /** Implements the `here` helper in the library slot filters module. */
  here: (row) => row.here,
  /** Implements the `none` helper in the library slot filters module. */
  none: (row) => !row.here && !row.users.length,
  /** Implements the `spare` helper in the library slot filters module. */
  spare: (row) => workbenchUnusedVersions([row]).length > 0,
};
/** Implements the `slotShow` helper in the library slot filters module. */
export const slotShow = (filter: string): SlotShow => SHOWS[filter as FilterKey] || SHOWS.all;
