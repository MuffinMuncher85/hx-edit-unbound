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
  all: () => true,
  captures: (row) => row.kind === "capture",
  irs: (row) => row.kind === "ir",
  free: () => false,
  here: (row) => row.here,
  none: (row) => !row.here && !row.users.length,
  spare: (row) => workbenchUnusedVersions([row]).length > 0,
};
export const slotShow = (filter: string): SlotShow => SHOWS[filter as FilterKey] || SHOWS.all;
