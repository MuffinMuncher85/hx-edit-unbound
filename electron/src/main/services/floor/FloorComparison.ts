// Reconciles this PC's current Floor store with the last record read from the Floor.

import { isRecord } from "../../../domain/backend/catalog/catalogRecord";
import type { FloorRecord } from "../../../domain/backend/live/floor/types";

export type Packs = Record<string, unknown>;

export interface FloorSide {
  source: string;
  packs: Packs | null;
  record: Packs;
}

export interface FloorComparison {
  gear: Packs | null;
  set: Packs | null;
  scenes: string[];
  unknown: string[];
}

/** Implements the `record` helper in the floor comparison module. */
export function record(value: unknown): Packs | null {
  return isRecord(value) ? value : null;
}

/** Implements the `recordPacks` helper in the floor comparison module. */
function recordPacks(sent: FloorRecord | null): Packs | null {
  return sent ? record(sent["packs"]) : null;
}

/** Implements the `freshAt` helper in the floor comparison module. */
function freshAt(seen: FloorRecord | null, launchedAt: number): boolean {
  const at = seen?.["at"];
  const value = typeof at === "number" ? at : typeof at === "string" ? Date.parse(at) : Number.NaN;
  return Number.isFinite(value) && value >= launchedAt - 120_000;
}

/** Implements the `floorSide` helper in the floor comparison module. */
export function floorSide(seen: FloorRecord | null, sent: FloorRecord | null, launchedAt: number): FloorSide {
  const sentPacks = recordPacks(sent);
  const read = seen?.["ok"] === true;
  const manifestPacks = record(record(seen?.["manifest"])?.["packs"]);
  const base: Packs = {
    read_at: seen?.["at"] ?? null,
    fresh: freshAt(seen, launchedAt),
    why: seen?.["why"] ?? null,
    names: record(seen?.["firmware"])?.["names"] ?? null,
    store: seen?.["store"] ?? null,
  };
  if (read && seen?.["store"] === false) {
    return {
      source: "read",
      packs: { gear: { base: "3d", overlay: null }, captures: { count: 0, slots: {} }, scenes: { count: 0, ids: [] } },
      record: base,
    };
  }
  if (read && manifestPacks) return { source: "read", packs: manifestPacks, record: base };
  if (read && seen?.["matches_record"] === true && sentPacks) return { source: "read", packs: sentPacks, record: base };
  if (sentPacks) return { source: "record", packs: sentPacks, record: base };
  if (read) return { source: "unknown", packs: null, record: base };
  return { source: "none", packs: null, record: base };
}

/** Compares the packs. */
export function comparePacks(now: Packs, floor: Packs | null): FloorComparison {
  const out: FloorComparison = { gear: null, set: null, scenes: [], unknown: [] };
  if (!floor) {
    out.unknown.push("gear", "captures", "scenes");
    return out;
  }
  compareGear(now, floor, out);
  compareCaptures(now, floor, out);
  compareScenes(now, floor, out);
  return out;
}

/** Compares the gear. */
function compareGear(now: Packs, floor: Packs, out: FloorComparison): void {
  const gear = record(floor["gear"]);
  if (!gear) {
    out.unknown.push("gear");
    return;
  }
  const mine = record(record(now["gear"])?.["overlay"]);
  const theirs = record(gear["overlay"]);
  const left = mine ? `${mine["id"]}:${mine["variant"]}` : "3d";
  const right = theirs ? `${theirs["id"]}:${theirs["variant"] ?? "named"}` : "3d";
  if (left !== right) out.gear = { now: mine?.["variant"] ?? "3d", floor: theirs?.["variant"] ?? "3d" };
}

/** Compares the captures. */
function compareCaptures(now: Packs, floor: Packs, out: FloorComparison): void {
  const captures = record(floor["captures"]);
  const mine = record(record(now["captures"])?.["set"]);
  const theirs = record(captures?.["set"]);
  if (!captures || !theirs) {
    out.unknown.push("captures");
    return;
  }
  if (!mine || (mine["ids_sha"] === theirs["ids_sha"] && mine["version"] === theirs["version"])) return;
  out.set = {
    floor: typeof theirs["count"] === "number" ? theirs["count"] : null,
    of: typeof mine["count"] === "number" ? mine["count"] : 0,
    older: true,
  };
}

/** Compares the scenes. */
function compareScenes(now: Packs, floor: Packs, out: FloorComparison): void {
  const scenes = record(floor["scenes"]);
  const mine = record(now["scenes"]);
  if (!scenes) {
    out.unknown.push("scenes");
    return;
  }
  if (!Array.isArray(scenes["ids"]) || !Array.isArray(mine?.["ids"])) return;
  const known = new Set(scenes["ids"].filter((item): item is string => typeof item === "string"));
  out.scenes = mine["ids"].filter((item): item is string => typeof item === "string" && !known.has(item));
}
