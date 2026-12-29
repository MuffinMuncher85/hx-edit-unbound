// Turns a Floor tool event into the reading kept in floor-seen.json. A failed status is a reading; a failed
// send/look is not allowed to erase the last one.

import { isRecord } from "../../../domain/backend/catalog/catalogRecord";
import type { FloorRecord, FloorToolEvent } from "../../../domain/backend/live/floor/types";

const WHYS = new Set(["not-connected", "unsupported", "busy", "no-developer-file", "error"]);

/** Implements the `firmwareOf` helper in the floor seen module. */
function firmwareOf(event: FloorToolEvent): Record<string, unknown> | null {
  const given = event["firmware"];
  if (isRecord(given)) {
    return {
      artPacks: typeof given["artPacks"] === "boolean" ? given["artPacks"] : null,
      names: given["names"] === "helix" || given["names"] === "real" ? given["names"] : null,
      version: typeof given["version"] === "number" ? given["version"] : null,
    };
  }
  return event.event === "status" ? { artPacks: null, names: null, version: null } : null;
}

/** Implements the `whyOf` helper in the floor seen module. */
function whyOf(event: FloorToolEvent): string {
  const said = event["why"];
  if (typeof said === "string" && WHYS.has(said)) return said === "no-developer-file" ? "error" : said;
  const code = String(event["code"] ?? "");
  const words = String(event["message"] ?? "").toLowerCase();
  if (code === "unsupported" || words.includes("unsupported") || words.includes("does not answer"))
    return "unsupported";
  if (code === "busy" || event["busy"] || words.includes("cannot claim") || words.includes("in use")) return "busy";
  if (
    code === "not-connected" ||
    ["no floor", "not found", "not connected", "no device", "no helix"].some((part) => words.includes(part))
  ) {
    return "not-connected";
  }
  return "error";
}

/** Implements the `manifestOf` helper in the floor seen module. */
function manifestOf(event: FloorToolEvent): FloorRecord | null {
  const manifest = event["manifest"];
  const state = event["manifest_state"];
  return isRecord(manifest) && (state === undefined || state === "ok") ? manifest : null;
}

/** Implements the `seenFromStatus` helper in the floor seen module. */
export function seenFromStatus(event: FloorToolEvent, previous: FloorRecord | null): FloorRecord {
  const at = new Date().toISOString();
  const firmware = firmwareOf(event) ?? (isRecord(previous?.["firmware"]) ? previous["firmware"] : null);
  if (firmware && firmware["artPacks"] === false) {
    return { at, ok: false, why: "unsupported", message: event.message ?? "", firmware };
  }
  if (event.event === "status") {
    const manifest = manifestOf(event);
    return {
      at,
      ok: true,
      via: event["via"] ?? null,
      store: manifest ? true : typeof event["store"] === "boolean" ? event["store"] : null,
      pictures: typeof event["pictures"] === "number" ? event["pictures"] : null,
      backgrounds: typeof event["backgrounds"] === "number" ? event["backgrounds"] : null,
      matches_record: Boolean(event["matches_record"]),
      partial: Boolean(event["partial"]),
      manifest,
      manifest_state: manifest ? "ok" : (event["manifest_state"] ?? null),
      verified: event["verified"] === true,
      firmware,
    };
  }
  return {
    at,
    ok: false,
    why: whyOf(event),
    message: event.message ?? "",
    firmware,
  };
}

/** Implements the `seenFromDone` helper in the floor seen module. */
export function seenFromDone(event: FloorToolEvent, previous: FloorRecord | null): FloorRecord {
  const firmware = isRecord(previous?.["firmware"]) ? previous["firmware"] : null;
  const manifest = manifestOf(event);
  return {
    at: new Date().toISOString(),
    ok: true,
    via: event["via"] ?? null,
    store: true,
    pictures: typeof event["pictures"] === "number" ? event["pictures"] : null,
    backgrounds: typeof event["backgrounds"] === "number" ? event["backgrounds"] : null,
    matches_record: true,
    partial: false,
    manifest,
    manifest_state: manifest ? "ok" : null,
    verified: true,
    firmware,
  };
}

/** Implements the `seenAfterLook` helper in the floor seen module. */
export function seenAfterLook(event: FloorToolEvent, previous: FloorRecord | null): FloorRecord | null {
  if (event.event !== "look" || !previous || previous["ok"] !== true) return null;
  const manifest = manifestOf(event);
  return manifest ? { ...previous, manifest } : null;
}

/** Implements the `restartAfterLook` helper in the floor seen module. */
export function restartAfterLook(event: FloorToolEvent): boolean {
  if (event.event !== "look") return false;
  return ["ram", "icons_ram"].some((part) => String(event[part] ?? "").includes("restart"));
}
