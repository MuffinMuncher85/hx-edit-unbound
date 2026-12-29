// Capture-slot projection for the Floor store: the known picture set, full-size set and per-slot pictures.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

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
    const icon = row.icon;
    if (typeof slot !== "number" || !Number.isInteger(slot) || slot < 1 || slot > 127) continue;
    if (typeof icon !== "string" || !icon) continue;
    const uploaded = options.library.repository.pictures.has(icon)
      ? options.library.repository.pictures.path(icon)
      : null;
    const small = uploaded ?? (options.folders.captures ? path.join(options.folders.captures, `${icon}.png`) : "");
    const picture = set[icon] ?? small;
    if (!picture || !existsSync(picture)) continue;
    slots[String(slot)] = set[icon] && ids.includes(icon) ? { ident: icon } : { picture, icon: small };
    try {
      shas[String(slot)] = shaShort(readFileSync(picture));
    } catch {
      // An unreadable picture is omitted from the comparison, never marked as sent.
    }
  }
  return { slots, shas, count: Object.keys(slots).length };
}
