// Builds the Art-pack page state (the shape the existing floor_packs/ views consume) from the local store,
// the last sent/seen records, readiness and the active download. Pure apart from the values its caller reads.

import type {
  FloorLookSettings,
  FloorPackDownload,
  FloorPackState,
  FloorReadiness,
  FloorRecord,
} from "../../../domain/backend/live/floor/types";
import type { FloorStoreResult } from "./FloorStoreBuilder";
import { comparePacks, floorSide, record, type Packs } from "./FloorComparison";
import { rowsFor } from "./FloorPackRows";

export interface FloorInstalled {
  named?: { installed: boolean; date?: string };
  plain?: { installed: boolean; date?: string };
  captures?: { installed: boolean; date?: string; count?: number };
}

export interface FloorStateOptions {
  settings: FloorLookSettings;
  readiness: FloorReadiness;
  store: FloorStoreResult;
  sent: FloorRecord | null;
  seen: FloorRecord | null;
  partial: boolean;
  restart: boolean;
  art: FloorPackDownload | null;
  installed: FloorInstalled;
  launchedAt: number;
  pending?: boolean;
}

/** Sends the minutes. */
function sendMinutes(store: FloorStoreResult): number {
  const captures = record(store.packsNow["captures"]);
  const set = record(captures?.["set"]);
  const count =
    typeof set?.["count"] === "number" ? set["count"] : typeof captures?.["count"] === "number" ? captures["count"] : 0;
  const scenes = store.sceneIds.length;
  const bytes = (412 + count) * 120 * 512 + scenes * 288 * 800 * 2;
  return Math.max(5, Math.ceil(bytes / (73_000_000 / 2361) / 300) * 5);
}

/** Implements the `headlineFor` helper in the floor state module. */
function headlineFor(
  options: FloorStateOptions,
  side: { source: string; packs: Packs | null; record: Packs },
  diff: ReturnType<typeof comparePacks>,
): Packs {
  const tools = options.readiness.tools && options.readiness.hxEditRes && options.readiness.usb;
  const choice = options.store.choice;
  const have =
    choice === "real-named" ? options.installed.named : choice === "real-plain" ? options.installed.plain : null;
  const noCaptureArt = options.store.captures > 0 && !options.store.capturesReady;
  if (!tools) return { key: "no-tools" };
  const why = side.record["why"];
  if (why === "unsupported") return { key: "unsupported" };
  if (why === "not-connected") return { key: "not-connected" };
  if (options.partial) return { key: "partial" };
  if ((choice === "real-named" || choice === "real-plain") && !have?.installed) {
    return { key: "need-download", variant: choice.slice(5) };
  }
  if (noCaptureArt) return { key: "need-captures", count: options.store.captures };
  if (side.source === "unknown") return { key: "unknown" };
  if (side.record["store"] === false) return { key: "no-store" };
  if (side.source === "none") return { key: "never-read" };
  if (diff.gear) {
    return diff.gear["now"] === "3d"
      ? { key: "floor-ahead", floor: diff.gear["floor"] }
      : { key: "gear-behind", ...diff.gear };
  }
  if (diff.set) return { key: "set-missing", ...diff.set };
  if (diff.scenes.length) return { key: "pictures-behind", scenes: diff.scenes.length };
  return { key: "in-step" };
}

/** Builds the floor state. */
export function buildFloorState(options: FloorStateOptions): FloorPackState {
  const side = floorSide(options.seen, options.sent, options.launchedAt);
  const diff = comparePacks(options.store.packsNow, side.packs);
  const headline = headlineFor(options, side, diff);
  const key = String(headline["key"]);
  const rows = rowsFor(options, side, diff);
  const namesDiffer = namesOff(options, side);
  const chip = chipFor(side, diff, key);
  return {
    ...identityFields(options, side, headline, rows, chip, namesDiffer, key),
    ...actionFields(options, side, key),
  } as FloorPackState;
}

/** Implements the `namesOff` helper in the floor state module. */
function namesOff(options: FloorStateOptions, side: { packs: Packs | null }): boolean {
  const namesNow = options.store.choice === "helix-3d" ? "helix" : "real";
  return side.packs !== null && side.packs["names"] !== undefined && side.packs["names"] !== namesNow;
}

/** Implements the `chipFor` helper in the floor state module. */
function chipFor(
  side: { source: string; packs: Packs | null },
  diff: ReturnType<typeof comparePacks>,
  key: string,
): Packs | null {
  const links: string[] = [];
  if (key === "no-tools") return null;
  if (["unsupported", "not-connected", "never-read"].includes(key)) return { key, tone: "off" };
  if (key === "partial") return { key: "stopped", tone: "wait" };
  if (key === "in-step" && links.length) return { key: "linking", tone: "ok", links };
  const behind = [
    "need-download",
    "need-captures",
    "unknown",
    "no-store",
    "floor-ahead",
    "gear-behind",
    "set-missing",
    "pictures-behind",
  ];
  if (behind.includes(key)) {
    return { key: "behind", tone: "wait", why: key, links, ...(diff.gear ?? {}), ...(diff.set ?? {}) };
  }
  return { key: "in-step", tone: "ok", source: side.source };
}

/** Implements the `identityFields` helper in the floor state module. */
function identityFields(
  options: FloorStateOptions,
  side: { source: string; packs: Packs | null; record: Packs },
  headline: Packs,
  rows: Packs[],
  chip: Packs | null,
  namesOffNow: boolean,
  key: string,
): Partial<FloorPackState> {
  return {
    choice: options.store.choice,
    rows: rows as unknown as FloorPackState["rows"],
    floor: {
      ...side.record,
      source: side.source,
      sent_at: options.sent?.["written"] ?? null,
      from_floor: options.sent?.["from_floor"] === true,
      sent_read_at: options.sent?.["read_at"] ?? null,
    },
    headline: {
      ...(headline as { key: string; [key: string]: unknown }),
      source: side.source,
      read_at: side.record["read_at"],
      fresh: side.record["fresh"],
    },
    chip,
    notes: namesOffNow && key !== "names" ? ["names"] : [],
    pending: options.pending === true,
    partial: options.partial,
    ready: options.readiness.ready,
    missing: options.readiness.missing,
  };
}

/** Implements the `actionFields` helper in the floor state module. */
function actionFields(
  options: FloorStateOptions,
  side: { source: string; packs: Packs | null },
  key: string,
): Partial<FloorPackState> {
  const capturesReady = options.store.capturesReady;
  return {
    can_send: options.readiness.ready && capturesReady && !options.partial && key !== "need-download",
    captures_ready: capturesReady,
    restart: options.restart && !options.partial,
    sends: buildSends(options),
    connection: buildConnection(options),
    art: options.art,
  };
}

/** Builds the sends. */
function buildSends(options: FloorStateOptions): Packs {
  return {
    overlay: record(record(options.store.packsNow["gear"])?.["overlay"]) ?? null,
    scenes: options.store.sceneIds.length,
    captures: options.store.captureSet ? options.store.captureSetExpected : options.store.captures,
    minutes: sendMinutes(options.store),
  };
}

/** Builds the connection. */
function buildConnection(options: FloorStateOptions): Packs {
  const firmware = record(options.seen?.["firmware"]);
  return {
    tools: options.readiness.tools && options.readiness.hxEditRes && options.readiness.usb,
    live: options.readiness.liveJson !== null,
    hx_edit: options.readiness.hxEditRes,
    usb: options.readiness.usb,
    can_read: options.readiness.canRead,
    last: options.seen?.["at"]
      ? { at: options.seen["at"], why: options.seen["why"] ?? null, via: options.seen["via"] ?? null }
      : null,
    firmware: firmware ?? null,
  };
}
