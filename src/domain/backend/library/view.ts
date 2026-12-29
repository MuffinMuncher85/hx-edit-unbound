// The library window's saved filters, layout and sort (nam_library.Library view state).

import { isRecord, type UnknownRecord } from "../catalog/catalogRecord";
import { GEARS, INSTRUMENTS } from "./constants";
import type { LibraryViewState } from "./types";

export const KEPT_VIEW_KEYS = ["filter", "instrument", "layout", "sortKey", "sortDirection"] as const;
export type KeptViewKey = (typeof KEPT_VIEW_KEYS)[number];

const UPDATE_KEYS: ReadonlySet<string> = new Set([
  "selected",
  "query",
  "filter",
  "instrument",
  "layout",
  "sortKey",
  "sortDirection",
  "revision",
]);

const SORT_KEYS: ReadonlySet<string> = new Set(["name", "gear", "instrument", "irSlots", "added"]);

/** Returns the default view state. */
export function defaultViewState(): LibraryViewState {
  return {
    selected: null,
    query: "",
    filter: "*",
    instrument: "*",
    layout: "list",
    sortKey: "name",
    sortDirection: 1,
    revision: 0,
  };
}

/** Implements the `validFilter` helper in the view module. */
function validFilter(value: unknown): boolean {
  return value === "*" || (typeof value === "string" && Object.prototype.hasOwnProperty.call(GEARS, value));
}

/** Implements the `validInstrument` helper in the view module. */
function validInstrument(value: unknown): boolean {
  return value === "*" || (typeof value === "string" && Object.prototype.hasOwnProperty.call(INSTRUMENTS, value));
}

/** nam_library._view_valid: the stored fields that must be one of the app's choices. */
export function isValidViewState(value: unknown): value is LibraryViewState {
  if (!isRecord(value)) return false;
  if (!validFilter(value["filter"]) || !validInstrument(value["instrument"])) return false;
  if (value["layout"] !== "list" && value["layout"] !== "grid") return false;
  if (typeof value["sortKey"] !== "string" || !SORT_KEYS.has(value["sortKey"])) return false;
  const direction = value["sortDirection"];
  if (typeof direction !== "number" || !Number.isInteger(direction)) return false;
  if (direction !== -1 && direction !== 1) return false;
  if (value["selected"] !== null && typeof value["selected"] !== "string") return false;
  return typeof value["query"] === "string";
}

/** nam_library._load_view: each stored field is kept on its own, one bad field keeps its default. */
export function applySavedView(saved: unknown): LibraryViewState {
  let view = defaultViewState();
  if (!isRecord(saved)) return view;
  for (const key of KEPT_VIEW_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(saved, key)) continue;
    const candidate: unknown = { ...view, [key]: saved[key] };
    if (isValidViewState(candidate)) view = candidate;
  }
  return view;
}

export interface ViewUpdate {
  view: LibraryViewState;
  changed: boolean;
  keptChanged: boolean;
}

/** Checks the `hasIdentity` condition. */
function hasIdentity(identities: ReadonlySet<string> | Readonly<UnknownRecord>, identity: string): boolean {
  if (identities instanceof Set) return identities.has(identity);
  return Object.prototype.hasOwnProperty.call(identities, identity);
}

/** Checks whether two values refer to the same except revision. */
function sameExceptRevision(left: LibraryViewState, right: LibraryViewState): boolean {
  return (
    left.selected === right.selected &&
    left.query === right.query &&
    left.filter === right.filter &&
    left.instrument === right.instrument &&
    left.layout === right.layout &&
    left.sortKey === right.sortKey &&
    left.sortDirection === right.sortDirection
  );
}

/** nam_library.update_view: validate the page's request and compute the next view. */
export function updateViewState(
  current: LibraryViewState,
  value: unknown,
  identities: ReadonlySet<string> | Readonly<UnknownRecord>,
): ViewUpdate | null {
  if (!isRecord(value)) return null;
  if (Object.keys(value).some((key) => !UPDATE_KEYS.has(key))) return null;
  const candidate: UnknownRecord = { ...current };
  for (const [key, item] of Object.entries(value)) {
    if (key !== "revision") candidate[key] = item;
  }
  if (!isValidViewState(candidate)) return null;
  if (candidate.selected !== null && !hasIdentity(identities, candidate.selected)) return null;
  if (candidate.query.length > 300) return null;
  if (sameExceptRevision(candidate, current)) {
    return { view: current, changed: false, keptChanged: false };
  }
  const keptChanged = KEPT_VIEW_KEYS.some((key) => candidate[key] !== current[key]);
  return { view: { ...candidate, revision: current.revision + 1 }, changed: true, keptChanged };
}
