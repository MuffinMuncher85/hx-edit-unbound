// The Floor's User IR slot facts: each slot's kind, library row/version and preset usage.

import { workbenchLoadedUse, workbenchSlotRows, workbenchSlotUsers } from "../../../domain/workbench";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import type { LibraryRow, LibrarySlotFact } from "./LibraryTypes";

interface VersionCapture {
  slot?: number;
  id?: string;
  version?: number;
}

interface SlotFactContext {
  here: Map<number, string>;
  versions: Map<number, VersionCapture>;
  usage: unknown;
  loaded: { setlist?: unknown; number?: unknown } | null;
  mine: ReturnType<typeof workbenchLoadedUse>;
  all: LibraryRow[];
}

/** Implements the `decorateSlotRow` helper in the library slot facts module. */
function decorateSlotRow(row: LibrarySlotFact, context: SlotFactContext): void {
  row.users = workbenchSlotUsers(context.usage, row.slot, context.loaded);
  row.here = context.here.has(row.slot);
  if (context.mine && !row.here && (context.mine.slots || []).includes(row.slot)) {
    (row.users as Array<Record<string, unknown>>).push({
      setlist: context.mine.setlist,
      preset: context.mine.preset,
      name: String(context.mine.name || "") + " (as saved)",
    });
  }
  const version = row.kind === "capture" ? context.versions.get(row.slot) : null;
  row.libRow =
    row.kind !== "capture"
      ? null
      : version
        ? context.all.find((entry) => entry.id === version.id) || null
        : context.all.find((entry) => (entry.irSlots || []).includes(row.slot)) || null;
  row.version = version ? String(version.version) : row.libRow ? "original" : null;
}

/** Builds the slot facts. */
export function buildSlotFacts(
  state: ServerSnapshot["state"],
  usage: unknown,
  all: LibraryRow[],
  setlistOf: () => number | null,
): LibrarySlotFact[] {
  if (!state) return [];
  const captures = (state as { irCaptures?: unknown }).irCaptures ?? state.captures;
  const rows = workbenchSlotRows(
    captures,
    state.irs,
    (state as { otherCaptures?: unknown }).otherCaptures,
  ) as LibrarySlotFact[];
  const here = new Map<number, string>();
  for (const block of state.blocks || [])
    if (Number.isInteger(block.slot)) here.set(block.slot as number, "Path " + (block.dsp + 1));
  const loaded = state.preset ? { setlist: setlistOf(), number: state.preset.number } : null;
  const versions = new Map<number, VersionCapture>(
    ((state as { versionCaptures?: VersionCapture[] }).versionCaptures || [])
      .filter((version) => version && Number.isInteger(version.slot))
      .map((version) => [version.slot as number, version]),
  );
  const mine = workbenchLoadedUse(usage, loaded as { setlist?: unknown; number?: unknown } | null);
  const context: SlotFactContext = {
    here,
    versions,
    usage,
    loaded: loaded as { setlist?: unknown; number?: unknown } | null,
    mine,
    all,
  };
  for (const row of rows) decorateSlotRow(row, context);
  return rows;
}
