// Capture-slot projection for the Floor store: the known picture set, full-size set and per-slot pictures.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import type { StoreEntry } from "../../../shared/types/floorCapture";
import type { FloorStoreOptions } from "./FloorStoreBuilder";

/** Implements the `shaShort` helper in the floor capture store module. */
function shaShort(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex").slice(0, 12);
}

/** Implements the `captureIds` helper in the floor capture store module. */
export function captureIds(capturesFolder: string | undefined): string[] {
  if (!capturesFolder) return [];
  try {
    const manifest = JSON.parse(readFileSync(path.join(capturesFolder, "icons.json"), "utf8")) as {
      icons?: { id?: unknown }[];
    };
    return (manifest.icons ?? []).map((icon) => icon.id).filter((id): id is string => typeof id === "string");
  } catch {
    return [];
  }
}

/** Implements the `captureSetOf` helper in the floor capture store module. */
export function captureSetOf(folder: string | undefined, ids: readonly string[]): Record<string, string> {
  if (!folder || ids.length === 0) return {};
  const out: Record<string, string> = {};
  for (const id of ids) {
    const file = path.join(folder, `${id}.png`);
    if (existsSync(file)) out[id] = file;
  }
  return Object.keys(out).length === ids.length ? out : {};
}

/** Adds one numbered capture picture to the store's slot map, skipping unreadable artwork. */
function addPicture(
  options: FloorStoreOptions,
  ids: readonly string[],
  set: Record<string, string>,
  slots: Record<string, unknown>,
  shas: Record<string, string>,
  slot: number,
  icon: unknown,
): void {
  if (typeof icon !== "string" || !icon) return;
  const uploaded = options.library.repository.pictures.has(icon)
    ? options.library.repository.pictures.path(icon)
    : null;
  const small = uploaded ?? (options.folders.captures ? path.join(options.folders.captures, `${icon}.png`) : "");
  const picture = set[icon] ?? small;
  if (!picture || !existsSync(picture)) return;
  slots[String(slot)] = set[icon] && ids.includes(icon) ? { ident: icon } : { picture, icon: small };
  try {
    shas[String(slot)] = shaShort(readFileSync(picture));
  } catch {
    // An unreadable picture is omitted from the comparison, never marked as sent.
  }
}

/** Implements the `slotsOf` helper in the floor capture store module. */
export function slotsOf(
  options: FloorStoreOptions,
  ids: readonly string[],
  set: Record<string, string>,
): { slots: Record<string, unknown>; shas: Record<string, string>; count: number } {
  const captures = [
    ...(options.host.state.captures as { slot?: unknown; icon?: unknown }[]),
    ...((options.host.state.versionCaptures as { slot?: unknown; icon?: unknown }[]) ?? []),
  ];
  const slots: Record<string, unknown> = {};
  const shas: Record<string, string> = {};
  for (const row of captures) {
    const slot = row.slot;
    if (typeof slot !== "number" || !Number.isInteger(slot) || slot < 1 || slot > 127) continue;
    addPicture(options, ids, set, slots, shas, slot, row.icon);
  }
  return { slots, shas, count: Object.keys(slots).length };
}

/** Uses store Model numbers for capture pictures only when the current capabilities report a store. */
export function storeSlotsOf(
  options: FloorStoreOptions,
  entries: readonly StoreEntry[],
  ids: readonly string[],
  set: Record<string, string>,
): { slots: Record<string, unknown>; shas: Record<string, string>; count: number } {
  const slots: Record<string, unknown> = {};
  const shas: Record<string, string> = {};
  const rows = options.library.view().rows;
  const byId = new Map(rows.map((row) => [row.id, row]));
  const byName = new Map<string, (typeof rows)[number]>();
  for (const row of rows) if (!byName.has(row.name)) byName.set(row.name, row);
  for (const entry of entries) {
    if (entry.damaged === true) continue;
    if (!Number.isInteger(entry.number) || entry.number < 1 || entry.number > 128) continue;
    const linked = entry.localAssetId ? byId.get(entry.localAssetId) : undefined;
    const row = linked ?? byName.get(entry.name);
    addPicture(options, ids, set, slots, shas, entry.number, row?.icon ?? options.library.autoIcon(entry.name));
  }
  return { slots, shas, count: Object.keys(slots).length };
}
