// The Workbench library view (workbench.library_view) from in-memory entries and injected pictures.

import {
  GEARS,
  INSTRUMENTS,
  libraryRow as libraryRowWithIcons,
  pickerGroups,
  pickIcon,
  iconFor,
  type IconRules,
} from "../library";
import type { CatalogEntry, IconResolver, LibraryRow } from "../library/types";
import type { DemoLibraryView } from "./types";

export interface LibraryViewOptions {
  iconRules?: IconRules;
  icons?: IconResolver;
  pickerGroups?: { label: string; ids: string[] }[];
  uploadedIcons?: ReadonlySet<string>;
  uploadedPictures?: Record<string, string>;
}

/** Implements the `resolverFrom` helper in the library view module. */
function resolverFrom(options: LibraryViewOptions): IconResolver | undefined {
  if (options.icons) return options.icons;
  const rules = options.iconRules;
  if (!rules) return undefined;
  const uploaded = options.uploadedIcons;
  return {
    /** Implements the `iconFor` helper in the library view module. */
    iconFor: (entry) => iconFor(entry, rules, (id) => uploaded?.has(id) ?? false),
    /** Implements the `iconAuto` helper in the library view module. */
    iconAuto: (name, gear) => pickIcon(name, gear, rules),
    /** Implements the `iconChosen` helper in the library view module. */
    iconChosen: (entry, icon) => entry.icon === icon,
  };
}

/** Implements the `rowsOf` helper in the library view module. */
function rowsOf(entries: Record<string, unknown>, icons: IconResolver | undefined): LibraryRow[] {
  const rows: LibraryRow[] = [];
  for (const [identity, value] of Object.entries(entries)) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) continue;
    rows.push(libraryRowWithIcons(identity, value as CatalogEntry, icons));
  }
  return rows;
}

/** Implements the `uploadedGroups` helper in the library view module. */
function uploadedGroups(
  pictures: Record<string, string>,
  groups: { label: string; ids: string[] }[],
): {
  pictures: Record<string, string>;
  groups: { label: string; ids: string[]; uploaded?: boolean }[];
} {
  const ids = Object.keys(pictures);
  if (ids.length === 0) return { pictures, groups };
  return {
    pictures,
    groups: [{ label: "Your pictures", ids: [...ids].reverse(), uploaded: true }, ...groups],
  };
}

/** Builds the library view. */
export function buildLibraryView(entries: Record<string, unknown>, options: LibraryViewOptions = {}): DemoLibraryView {
  const icons = resolverFrom(options);
  const rows = rowsOf(entries, icons);
  const groups = options.pickerGroups ?? (options.iconRules ? pickerGroups(options.iconRules) : []);
  const pictures = options.uploadedPictures ?? {};
  const combined = uploadedGroups(pictures, groups);
  return {
    rows,
    problem: null,
    pictures: combined.pictures,
    groups: combined.groups,
    gears: { ...GEARS },
    instruments: { ...INSTRUMENTS },
  };
}
