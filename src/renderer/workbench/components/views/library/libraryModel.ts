// Pure helpers and labels for the Workbench's library view: the capture/slot facts, version labels and wording.

import {
  workbenchLoadedUse,
  workbenchSlotCount,
  workbenchSlotRows,
  workbenchSlotUsers,
  workbenchVersionPlace,
} from "../../../../../domain/workbench";
import type {
  LibraryCaptureRow,
  LibraryCatalog,
  LibraryFloorStatus,
  LibraryLibrary,
  LibraryLightStatus,
  LibrarySlotUser,
  LibrarySlotView,
  LibraryStateView,
  LibraryVersion,
  LibraryVersionCapture,
  LibraryVersionInfo,
  LibraryVersionPlace,
} from "./libraryTypes";

export const SEARCH =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/></svg>';
export const TICK =
  '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 6.5l2.6 2.6L10 3.4"/></svg>';

export const VERSION_INFO: Record<string, LibraryVersionInfo> = {
  original: { name: "Original", detail: "The capture as it is. Plays in a NAM A2 Lite block." },
  pedal: { name: "Pedal", detail: "A small model of the capture. Plays in a NAM Pedal block (pedal firmware)." },
  light16: {
    name: "Light",
    detail:
      "The same NAM model with 16 of its 23 layers. Plays in a NAM Lite 16 block, which needs a Floor firmware that skips the unused layers.",
  },
  light14: {
    name: "Lighter",
    detail:
      "The same NAM model with 14 of its 23 layers. Plays in a NAM Lite 14 block, which needs a Floor firmware with that block.",
  },
};
export const DOWNLOAD = "about 300 MB";

/** Implements the `dateOf` helper in the library model module. */
export const dateOf = (when?: string | null): string => {
  const date = new Date(String(when) + "T12:00:00");
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
};
/** Handles the floor event. */
export const onFloor = (row: { irSlots?: number[] }): boolean => (row.irSlots || []).length > 0;
/** Creates a value from words. */
export const fromWords = (row: { source?: string }): string => {
  const source = String(row.source || "");
  if (/^https:\/\/(www\.)?tone3000\.com\//.test(source)) return "tone3000";
  return source === "file" ? "file" : source ? "other" : "";
};
/** Implements the `number3` helper in the library model module. */
export const number3 = (value: unknown): string => String(value).padStart(3, "0");
/** Implements the `unitShare` helper in the library model module. */
export const unitShare = (units: number): number => Math.round((units / 75) * 100);

/** Implements the `versionInfo` helper in the library model module. */
export function versionInfo(key: string | null | undefined): LibraryVersionInfo | undefined {
  return key ? VERSION_INFO[key] : undefined;
}

/** Implements the `pictureUrls` helper in the library model module. */
export function pictureUrls(library: LibraryLibrary, catalog: LibraryCatalog, icon?: string | null): string[] {
  if (!icon) return [];
  const picture = library.pictures?.[icon];
  if (picture) return [picture];
  return ((catalog.captures && catalog.captures.pictures) || []).map((url) =>
    url.replace("{icon}", encodeURIComponent(icon)),
  );
}

/** Loads the or. */
export function loadOr(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Implements the `versionNotYet` helper in the library model module. */
export function versionNotYet(fs: LibraryFloorStatus, key: string): string {
  if (key === "pedal" && !fs.pedal_block) return "Needs the pedal firmware";
  if (key === "light16" && fs.lite16_block !== true) return "Needs a firmware that skips layers";
  if (key === "light14" && fs.lite14_block !== true) return "Needs a firmware with the NAM Lite 14 block";
  return "";
}

/** Implements the `versionShare` helper in the library model module. */
export function versionShare(fs: LibraryFloorStatus, key: string): string {
  const namLoad = loadOr(fs.nam_load, 36);
  const pedalLoad = loadOr(fs.pedal_load, 7.5);
  const lite16Load = loadOr(fs.lite16_load, 27.5);
  const lite14Load = loadOr(fs.lite14_load, 25.5);
  /** Implements the `share1` helper in the library model module. */
  const share1 = (units: number): string => unitShare(units) + "% of a DSP";
  if (key === "light14") {
    return fs.lite14_block === true
      ? share1(lite14Load)
      : "~" + unitShare((namLoad * 27.7) / 36) + "% after a firmware update";
  }
  if (key === "original") return share1(namLoad);
  if (key === "pedal") return share1(pedalLoad);
  return fs.lite16_block === true
    ? share1(lite16Load)
    : "~" + unitShare((namLoad * 29) / 36) + "% after a firmware update";
}

/** Implements the `versionVerdict` helper in the library model module. */
export function versionVerdict(key: string, version?: LibraryVersion): string {
  if (key === "original") return "as it came";
  if (version?.quality === "same") return "sounds the same";
  if (version?.quality === "different") return "may sound different";
  return "not compared";
}

/** Implements the `loadedPresetOf` helper in the library model module. */
export function loadedPresetOf(state: LibraryStateView | null | undefined): { setlist: number; number: number } | null {
  return state && state.preset ? { setlist: state.preset.setlist, number: state.preset.number } : null;
}

/** Implements the `blockSlotsOf` helper in the library model module. */
export function blockSlotsOf(state: LibraryStateView | null | undefined): number[] {
  return ((state && state.blocks) || [])
    .map((block) => block.slot)
    .filter((slot): slot is number => Number.isInteger(slot));
}

/** Implements the `versionPlace` helper in the library model module. */
export function versionPlace(
  row: LibraryCaptureRow,
  key: string,
  usage: unknown,
  loadedPreset: { setlist?: unknown; number?: unknown } | null,
  blockSlots: unknown,
): LibraryVersionPlace {
  return workbenchVersionPlace(
    key === "original" ? row.irSlots : (row.versionSlots || {})[key],
    usage,
    loadedPreset,
    blockSlots,
  );
}

/** Builds the library slot rows. */
export function buildLibrarySlotRows(
  state: LibraryStateView,
  catalog: LibraryCatalog,
  library: LibraryLibrary,
  usage: unknown,
): LibrarySlotView[] {
  const rows = workbenchSlotRows(state.captures, state.irs, state.otherCaptures);
  const here = new Set<number>();
  for (const block of state.blocks || [])
    if (Number.isInteger(block.slot) && block.slot !== undefined) here.add(block.slot);
  const versions = new Map<number, LibraryVersionCapture>();
  for (const version of state.versionCaptures || []) {
    if (version && Number.isInteger(version.slot) && version.slot !== undefined) versions.set(version.slot, version);
  }
  const loaded = loadedPresetOf(state);
  const mine = workbenchLoadedUse(usage, loaded);
  return rows.map((row) => {
    const users = workbenchSlotUsers(usage, row.slot, loaded) as LibrarySlotUser[];
    const inHere = here.has(row.slot);
    if (mine && !inHere && (mine.slots || []).includes(row.slot)) {
      users.push({
        setlist: mine.setlist as string | number | null | undefined,
        preset: mine.preset as string | number,
        name: String(mine.name) + " (as saved)",
      });
    }
    const version = row.kind === "capture" ? (versions.get(row.slot) ?? null) : null;
    const libRow =
      row.kind !== "capture"
        ? null
        : version
          ? library.rows.find((capture) => capture.id === version.id) || null
          : library.rows.find((capture) => (capture.irSlots || []).includes(row.slot)) || null;
    const versionKey = version ? String(version.version) : libRow ? "original" : null;
    const irModel = (catalog.models || {})["HD2_ImpulseResponse1024"];
    const pictures =
      row.kind === "ir"
        ? ((irModel && irModel.pictures) || []).slice()
        : pictureUrls(library, catalog, row.icon || (libRow && libRow.icon));
    return { ...row, users, here: inHere, libRow, version: versionKey, pictureUrls: pictures };
  });
}

/** Implements the `slotCounting` helper in the library model module. */
export function slotCounting(state: LibraryStateView): { captures: number; irs: number; used: number } {
  const slotCount = workbenchSlotCount(state.captures, state.irs, state.otherCaptures);
  return {
    captures: slotCount.captures + (state.slot128 ? 1 : 0),
    irs: slotCount.irs,
    used: slotCount.used + (state.slot128 ? 1 : 0),
  };
}

/** Implements the `lightWords` helper in the library model module. */
export function lightWords(light: LibraryLightStatus | null | undefined): string {
  if (!light) return "";
  /** Implements the `pct` helper in the library model module. */
  const pct = (value?: number | null): string =>
    typeof value === "number" && Number.isFinite(value) ? (100 * value).toFixed(2) + "%" : "";
  if (light.running) {
    return (
      (light.name ? light.name + ": " : "") +
      (light.step ? "step " + light.step + " / " + light.steps + " · error " + pct(light.best) : "Preparing…")
    );
  }
  if (light.done)
    return (
      "Done. Error " +
      (light.before != null ? pct(light.before) + " (full) → " : "") +
      pct(light.after) +
      " (" +
      light.layers +
      " layers)."
    );
  if (light.error) return light.cancelled ? "Cancelled." : light.error;
  return "";
}

/** Deletes the capture message. */
export function deleteCaptureMessage(row: LibraryCaptureRow): string {
  return (
    "Delete “" +
    row.name +
    "” from the library on this PC? Its file and its versions are deleted here. " +
    ((row.irSlots || []).length
      ? "The Floor keeps it in slot " + row.irSlots.join(", ") + ": that slot is not cleared."
      : "It is not on the Floor.")
  );
}
