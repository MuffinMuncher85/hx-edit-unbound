// The drawer view model: its capture/IR grouping, chips, rows, swatch pictures and empty/trouble words.

import { workbenchLibraryWords } from "../../../domain/workbench";
import { ICON, RAIL_ICON } from "./LayoutViewAssets";
import type { DrawerKind, LayoutViewDeps } from "./LayoutViewTypes";
import type { LibraryRow } from "./LibraryService";
import { modeWord } from "./LayoutViewWords";

export interface DrawerBuildState {
  drawer: string;
  kind: DrawerKind;
  all: LibraryRow[];
  inUse: number | null | undefined;
  capKind: string;
  capQuery: string;
  capQueryText: string;
}

/** Implements the `drawerGroupOf` helper in the layout view drawer models module. */
function drawerGroupOf(deps: LayoutViewDeps, kind: DrawerKind, item: LibraryRow): string {
  return kind.kinds ? deps.blockFacts.namKind(item) : "";
}

/** Implements the `drawerGroups` helper in the layout view drawer models module. */
function drawerGroups(
  deps: LayoutViewDeps,
  kind: DrawerKind,
  all: LibraryRow[],
): { groups: string[]; counts: Map<string, number> } {
  const groups = kind.kinds ? deps.blockFacts.namKinds().map((group) => group.name) : [""];
  const counts = new Map<string, number>();
  for (const item of all) {
    const group = drawerGroupOf(deps, kind, item);
    counts.set(group, (counts.get(group) || 0) + 1);
  }
  return { groups, counts };
}

/** Implements the `drawerRow` helper in the layout view drawer models module. */
function drawerRow(
  deps: LayoutViewDeps,
  drawer: string,
  kind: DrawerKind,
  inUse: number | null | undefined,
  item: LibraryRow,
): Record<string, unknown> {
  const [name, sub] = kind.words(item);
  const fromStore = item.storage === "store";
  return {
    item,
    name,
    sub,
    on: item.slot === inUse,
    slotText: item.slot === inUse ? "in use" : (fromStore ? "store " : "slot ") + String(item.slot),
    title: name + (fromStore ? " (Store number " : " (IR slot ") + String(item.slot) + ")",
    pictureUrls: drawer === "captures" ? deps.blockFacts.captureUrls(item) : [],
  };
}

/** Implements the `drawerSection` helper in the layout view drawer models module. */
function drawerSection(
  deps: LayoutViewDeps,
  drawer: string,
  kind: DrawerKind,
  group: string,
  shown: LibraryRow[],
  inUse: number | null | undefined,
): Record<string, unknown> | null {
  const rows = shown.filter((item) => drawerGroupOf(deps, kind, item) === group);
  return rows.length
    ? { group: group || "", rows: rows.map((item) => drawerRow(deps, drawer, kind, inUse, item)) }
    : null;
}

/** Implements the `drawerChips` helper in the layout view drawer models module. */
function drawerChips(
  all: LibraryRow[],
  groups: string[],
  counts: Map<string, number>,
  capKind: string,
): Array<Record<string, unknown>> {
  return [
    { group: "", label: "All", count: all.length, on: !capKind },
    ...groups
      .filter((group) => counts.has(group))
      .map((group) => ({ group, label: group, count: counts.get(group), on: capKind === group })),
  ];
}

/** Implements the `drawerData` helper in the layout view drawer models module. */
function drawerData(
  deps: LayoutViewDeps,
  state: DrawerBuildState,
  groups: string[],
  counts: Map<string, number>,
  capKind: string,
  sections: Array<Record<string, unknown> | null>,
  said: { trouble: string; empty: string },
): Record<string, unknown> {
  const { drawer, kind, all, capQueryText } = state;
  return {
    which: drawer,
    title: kind.title,
    countText: all.length + modeWord(deps, " on the Floor", " in the demo"),
    search: kind.search,
    query: capQueryText,
    kinds: kind.kinds,
    chips: kind.kinds ? drawerChips(all, groups, counts, capKind) : [],
    rows: sections,
    trouble: said.trouble || "",
    empty: said.empty || "",
    foot: kind.foot,
    dropHint: kind.dropHint,
    canManage: drawer === "captures",
    expandIcon: ICON.expand,
    irIcon: RAIL_ICON.ir,
  };
}

/** Builds the drawer model. */
export function buildDrawerModel(
  deps: LayoutViewDeps,
  state: DrawerBuildState,
): { capKind: string; data: Record<string, unknown> } {
  const { drawer, kind, all, inUse, capQuery } = state;
  const { groups, counts } = drawerGroups(deps, kind, all);
  const capKind = state.capKind && counts.has(state.capKind) ? state.capKind : "";
  const shown = all.filter(
    (item) =>
      (!capKind || drawerGroupOf(deps, kind, item) === capKind) &&
      (!capQuery || String(item.name).toLowerCase().includes(capQuery)),
  );
  const sections = groups
    .map((group) => drawerSection(deps, drawer, kind, group, shown, inUse))
    .filter((section) => section !== null);
  const said = workbenchLibraryWords(
    drawer === "captures" ? deps.server.library : null,
    all.length,
    shown.length,
    kind,
  );
  const data = drawerData(deps, state, groups, counts, capKind, sections, said);
  return { capKind, data };
}
