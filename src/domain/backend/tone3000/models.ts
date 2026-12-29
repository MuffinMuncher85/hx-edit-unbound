// TONE3000 model/tone validation and naming from tone3000.py and tone_session.py.

import { isRecord, type UnknownRecord } from "../catalog/catalogRecord";
import { IR_NAME_LIMIT } from "../library/constants";
import { checkNam } from "../library/rules";
import { KEY_PREFIX, TONE_GEARS, WINDOWS_DEVICE } from "./constants";
import { ToneError } from "./errors";
import { toneUrlFor } from "./urls";

const INVALID_PROFILE = "TONE3000 returned an invalid profile ID.";
const UNSAFE_LABEL = /[<>:"/\\|?*\u0000-\u001f\u007f]/g;

/** tone_session._number: a positive integer, refusing booleans and non-numeric values. */
export function numberFromField(value: unknown, message = INVALID_PROFILE): number {
  let number: number;
  if (typeof value === "boolean") throw new ToneError(message);
  if (typeof value === "number" && Number.isInteger(value)) number = value;
  else if (typeof value === "string" && /^[0-9]{1,18}$/.test(value.trim())) number = Number(value.trim());
  else throw new ToneError(message);
  if (number <= 0) throw new ToneError(message);
  return number;
}

/** tone_session.model_number: the numeric model ID, or ToneError when unusable. */
export function modelNumber(model: unknown): number {
  if (!isRecord(model)) throw new ToneError("TONE3000 returned an invalid profile.");
  const number = numberFromField(model["id"]);
  if (String(number).length > IR_NAME_LIMIT - "T3K ".length) throw new ToneError(INVALID_PROFILE);
  return number;
}

/** Implements the `asciiOnly` helper in the models module. */
function asciiOnly(value: string): string {
  let kept = "";
  for (const character of value) {
    if ((character.codePointAt(0) ?? 0) <= 0x7f) kept += character;
  }
  return kept;
}

/** Implements the `safeLabel` helper in the models module. */
function safeLabel(raw: unknown): string {
  let label = asciiOnly(typeof raw === "string" ? raw : "").replace(UNSAFE_LABEL, "_");
  label = label.replace(/^[ .]+|[ .]+$/g, "");
  if (label.includes(".")) {
    const head = (label.split(".")[0] ?? "").replace(/\s+$/g, "");
    if (WINDOWS_DEVICE.test(head)) label = `_${label}`;
  }
  return label;
}

/** tone_session.model_name: sanitized ASCII name, at most IR_NAME_LIMIT characters, ending in the ID. */
export function modelName(model: unknown, number?: number): string {
  const id = number ?? modelNumber(model);
  const digits = String(id);
  const raw = isRecord(model) ? model["name"] : "";
  let label = safeLabel(raw);
  label = label.slice(0, IR_NAME_LIMIT - digits.length - 1).replace(/[ .]+$/g, "");
  return label ? `${label} ${digits}` : `T3K ${digits}`;
}

/** tone3000.prepare_model: the downloaded capture's name with a mode tag before the model ID. */
export function prepareModelName(model: unknown, tag = "", number?: number): string {
  const id = number ?? modelNumber(model);
  const digits = String(id);
  const raw = isRecord(model) ? model["name"] : "";
  let label = safeLabel(raw);
  label = label.slice(0, IR_NAME_LIMIT - digits.length - 1 - tag.length).replace(/[ .]+$/g, "");
  return label ? `${label}${tag} ${digits}` : `T3K${tag} ${digits}`;
}

/** tone_session._a2: whether a model returned by get_tone is architecture 2. */
export function isA2Model(model: unknown): boolean {
  if (!isRecord(model)) return false;
  const version = model["architecture_version"];
  return version === undefined || version === null || version === 2 || version === "2";
}

/** Implements the `toneGearAllowed` helper in the models module. */
export function toneGearAllowed(gear: unknown): boolean {
  return typeof gear === "string" && TONE_GEARS.has(gear);
}

/** tone3000.get_tone's tone check: a NAM amp, amp + cab or pedal tone. */
export function validateToneForImport(tone: unknown): void {
  if (!isRecord(tone) || tone["format"] !== "nam" || !toneGearAllowed(tone["gear"])) {
    throw new ToneError("Choose a NAM amp, amp + cab or pedal tone.");
  }
}

export interface SelectedModel {
  model: UnknownRecord;
  number: number;
  name: string;
  url: string;
  source: string;
  gear: string;
  toneName: string;
}

/** tone_session._run: the first compatible A2 model of a tone, validated. */
export function selectA2Model(tone: unknown, models: unknown, toneId: number): SelectedModel {
  const record = isRecord(tone) ? tone : {};
  const candidates = Array.isArray(models) ? models : [];
  const model = candidates.find((item): item is UnknownRecord => isRecord(item) && isA2Model(item));
  if (!model) throw new ToneError("This tone has no compatible A2 NAM profiles.");
  const number = modelNumber(model);
  const name = modelName(model, number);
  const url = model["model_url"];
  if (typeof url !== "string" || !url) throw new ToneError("TONE3000 did not return a downloadable A2 profile.");
  return {
    model,
    number,
    name,
    url,
    source: toneUrlFor(record, toneId),
    gear: typeof record["gear"] === "string" ? record["gear"] : "",
    toneName: typeof record["name"] === "string" ? record["name"] : "",
  };
}

/** tone_session._run's result validation for the selected tone and access token. */
export function readSelectionResult(result: unknown): { toneId: number; token: string } {
  if (!Array.isArray(result) || result.length !== 2) {
    throw new ToneError("TONE3000 did not return a selected tone.");
  }
  const toneId = numberFromField(result[0], "TONE3000 did not return a valid tone ID.");
  const token = result[1];
  if (typeof token !== "string" || !token) throw new ToneError("TONE3000 did not return an access token.");
  return { toneId, token };
}

/** tone_session._nam_bytes: validate the downloaded .nam bytes. */
export function validateDownloadedNam(data: unknown): Uint8Array {
  if (!(data instanceof Uint8Array)) throw new ToneError("TONE3000 did not return a .nam file.");
  if (data.length === 0) throw new ToneError("TONE3000 returned an empty .nam file.");
  try {
    checkNam(data);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new ToneError(`TONE3000 returned an unusable .nam file: ${message}.`);
  }
  return data;
}

/** tone_session._valid_key: a Publishable Key, never a Secret Key. */
export function validPublishableKey(value: unknown): value is string {
  if (typeof value !== "string" || !value.startsWith(KEY_PREFIX) || value.length <= KEY_PREFIX.length) return false;
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code <= 0x20 || code > 0x7e) return false;
  }
  return true;
}

/** The message read_publishable_key gives for an empty or invalid key; null when valid. */
export function publishableKeyProblem(value: string, where: string): string | null {
  if (!value) return `The TONE3000 Publishable Key in ${where} is empty.`;
  if (!validPublishableKey(value)) {
    return (
      `The TONE3000 Publishable Key in ${where} is not valid. Use the Publishable Key ` +
      "(it starts with t3k_pub_), not a Secret Key."
    );
  }
  return null;
}
