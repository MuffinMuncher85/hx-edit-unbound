// NAM library classification rules: capture names, gear metadata, instrument guesses and the
// .nam file check. Filesystem work stays in the repository.

import { isRecord, type UnknownRecord } from "../catalog/catalogRecord";
import {
  AMP_GEARS,
  BASS_NAME,
  IDENTITY_PATTERN,
  MAX_NAM_FILE,
  SOUNDS_SAME_ERROR,
  isInstrumentName,
  type InstrumentName,
} from "./constants";

const TRAINER_GEAR: Readonly<Record<string, string>> = {
  amp: "amp",
  preamp: "amp",
  amp_cab: "amp-cab",
  amp_pedal_cab: "amp-cab",
  pedal: "pedal",
  pedal_amp: "pedal",
  studio: "outboard",
};

const UTF8 = new TextDecoder("utf-8", { fatal: true });

export type VersionQuality = "same" | "different" | "unknown";

/** Implements the `textOrEmpty` helper in the rules module. */
function textOrEmpty(value: unknown): string {
  return value === undefined || value === null || value === false || value === 0 || value === "" ? "" : String(value);
}

/** Decodes the JSON. */
function decodeJson(text: string): unknown {
  return JSON.parse(text.replace(/^\uFEFF/, "")) as unknown;
}

/** Decodes the utf8. */
function decodeUtf8(data: Uint8Array): string {
  return UTF8.decode(data);
}

/** nam_library.version_quality: 'same'/'different' when the fit reported an error, else 'unknown'. */
export function versionQuality(error: unknown): VersionQuality {
  if (typeof error !== "number" || Number.isNaN(error) || error < 0) return "unknown";
  return error <= SOUNDS_SAME_ERROR ? "same" : "different";
}

/** nam_library.instrument_auto: bass when the name says so, guitar for amps/cabs, else any. */
export function instrumentAuto(entry: UnknownRecord): InstrumentName {
  const name = `${textOrEmpty(entry["name"])} ${textOrEmpty(entry["irName"])}`;
  if (BASS_NAME.test(name)) return "bass";
  const gear = textOrEmpty(entry["gear"]);
  return AMP_GEARS.has(gear) ? "guitar" : "any";
}

/** The user's chosen instrument when valid, else the automatic one. */
export function instrumentOf(entry: UnknownRecord): InstrumentName {
  const chosen = entry["instrument"];
  return isInstrumentName(chosen) ? chosen : instrumentAuto(entry);
}

/** nam_library.data_gear: NAM trainer metadata gear names -> library gear names. */
export function dataGear(data: Uint8Array): string {
  try {
    const model = decodeJson(decodeUtf8(data));
    if (!isRecord(model)) return "";
    const metadata = model["metadata"];
    if (!isRecord(metadata)) return "";
    const gear = metadata["gear_type"];
    if (typeof gear !== "string") return "";
    return TRAINER_GEAR[gear] ?? "";
  } catch {
    return "";
  }
}

/** nam_library.check_nam: throw unless data is a NAM model file. */
export function checkNam(data: Uint8Array): void {
  if (data.length > MAX_NAM_FILE) throw new Error("too large for a NAM capture");
  let model: unknown;
  try {
    model = decodeJson(decodeUtf8(data));
  } catch {
    throw new Error("not a NAM capture (not a .nam model file)");
  }
  if (!isRecord(model) || typeof model["architecture"] !== "string" || !Array.isArray(model["weights"])) {
    throw new Error("not a NAM capture (no model architecture and weights)");
  }
}

/** Checks whether the value is a capture identity. */
export function isCaptureIdentity(value: unknown): value is string {
  return typeof value === "string" && IDENTITY_PATTERN.test(value);
}

/** nam_convert.ascii_name: printable ASCII with typographic lookalikes made plain. */
export function asciiName(stem: string): string {
  const plain = String(stem)
    .replace(/[\u2013\u2014\u2012\u2212\u2010\u2011]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u00a0/g, " ")
    .replace(/\u2026/g, "...");
  let kept = "";
  for (const character of plain) {
    const code = character.codePointAt(0) ?? 0;
    if (code >= 0x20 && code <= 0x7e) kept += character;
  }
  return kept.split(/\s+/).filter(Boolean).join(" ") || "Preview";
}

/** Implements the `stripEnd` helper in the rules module. */
function stripEnd(value: string, characters: string): string {
  let end = value.length;
  while (end > 0 && characters.includes(value[end - 1] ?? "")) end -= 1;
  return value.slice(0, end);
}

/** Implements the `stripStart` helper in the rules module. */
function stripStart(value: string, characters: string): string {
  let start = 0;
  while (start < value.length && characters.includes(value[start] ?? "")) start += 1;
  return value.slice(start);
}

/** nam_convert.keep_end: cut the middle of a long name so its ending survives. */
export function keepEnd(stem: string, limit = 31): string {
  if (stem.length <= limit) return stripEnd(stem, " .");
  const tail = Math.min(18, Math.floor((limit * 3) / 5));
  const head = stripEnd(stem.slice(0, limit - 1 - tail), " .-_,");
  const ending = stripStart(stem.slice(-tail), " .,");
  return stripEnd(`${head}~${ending}`, " .");
}

/** nam_convert file stems and names. */
export function fileStem(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}
