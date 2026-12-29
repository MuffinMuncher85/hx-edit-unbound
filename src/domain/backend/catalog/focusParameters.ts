// Pure metadata used by focus_view's catalog: category labels, model parameter definitions, tints,
// picture URLs and NAM capture kinds. No settings/file reads.

import { isRecord, type UnknownRecord } from "./catalogRecord";

export const HOSTS = {
  app: "app.focus.example",
  models: "models.focus.example",
  full: "full.focus.example",
  captures: "captures.focus.example",
  capturesfull: "capturesfull.focus.example",
  scenes: "scenes.focus.example",
  plates: "plates.focus.example",
  realgear: "realgear.focus.example",
} as const;

export type FocusHost = keyof typeof HOSTS;

export const NAM_TINT: readonly number[] = [0xb0, 0x70, 0xe0];
export const NEUTRAL: readonly number[] = [0x98, 0x98, 0x98];
export const NAM_KINDS: readonly { name: string; gears: readonly string[] }[] = [
  { name: "NAM Amp", gears: ["amp", "preamp"] },
  { name: "NAM Amp + cab", gears: ["amp-cab", "amp-pedal-cab"] },
  { name: "NAM Cab", gears: ["cab"] },
  { name: "NAM Pedal", gears: ["pedal", "pedal-amp"] },
  { name: "NAM Other", gears: [] },
];
export const SMALL_SCENE = { w: 800, h: 480, focus: [0.5, 0.625], zoom: 1.0, gain: 1.0 };

export const CATEGORY_LABELS: Readonly<Record<string, string>> = {
  amp: "Amp",
  preamp: "Preamp",
  distortion: "Distortion",
  cab: "Cab",
  "impulse response": "IR",
  dynamics: "Dynamics",
  eq: "EQ",
  modulation: "Modulation",
  delay: "Delay",
  reverb: "Reverb",
  filter: "Filter",
  pitchsynth: "Pitch/Synth",
  wah: "Wah",
  volumepan: "Volume/Pan",
  input: "Input",
  output: "Output",
  sendreturn: "Send/Return",
  split: "Split",
  merge: "Merge",
  looper: "Looper",
};

export const CATEGORY_LABEL_KEYS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(CATEGORY_LABELS).map(([key, label]) => [label, key]),
);

export interface FocusAssignment {
  default: string;
  category: Record<string, string>;
}

export const DEFAULT_ASSIGN: FocusAssignment = {
  default: "studio",
  category: {
    amp: "stage",
    preamp: "stage",
    distortion: "studio",
    cab: "stage",
    "impulse response": "stage",
    dynamics: "studio",
    eq: "studio",
    modulation: "aurora",
    delay: "deep_sea",
    reverb: "cloud_sunset",
    filter: "ice_cave",
    pitchsynth: "space",
    wah: "studio",
    volumepan: "studio",
    input: "foh_desk",
    output: "rack",
    sendreturn: "patch_bay",
    split: "road_cases",
    merge: "black",
    looper: "soft_glow",
  },
};

/** Implements the `assignCategories` helper in the focus parameters module. */
function assignCategories(category: Record<string, string>, chosen: UnknownRecord): void {
  if (!isRecord(chosen.category)) return;
  for (const [key, value] of Object.entries(chosen.category)) {
    if (typeof value === "string") category[key] = value;
  }
}

/** focus_view.assignment(): floorLook.assign over the Floor tool's defaults, with malformed values left out. */
export function focusAssignment(settings: unknown): FocusAssignment {
  const record = isRecord(settings) ? settings : {};
  const look = isRecord(record.floorLook) ? record.floorLook : {};
  const chosen = isRecord(look.assign) ? look.assign : {};
  const category = { ...DEFAULT_ASSIGN.category };
  assignCategories(category, chosen);
  const fallback = typeof chosen.default === "string" ? chosen.default : DEFAULT_ASSIGN.default;
  return { default: fallback, category };
}

const HIDDEN = ["@enabled", "@stereo", "@bypassvolume", "@type", "@model", "@position", "@path"] as const;
const RULE_KEYS = ["format", "formatUnits", "dspToDisplayScale", "minimumValue", "maximumValue", "isDiscrete"] as const;

export interface ParameterSync {
  switch: string;
  note: string;
  min: unknown;
}

export interface ModelParameter {
  id: string;
  name: string;
  min: unknown;
  max: unknown;
  default: unknown;
  display: string;
  kind: "knob" | "switch" | "steps";
  whole?: true;
  sync?: ParameterSync;
}

interface KeyOrder {
  key: string;
  label: unknown;
  sync?: [string, string];
}

/** A display type's rules, following aliases (comp_attack -> time_ms). */
export function controlRules(controls: unknown, display: string): UnknownRecord {
  const source = isRecord(controls) ? controls : {};
  let spec: unknown = source[display] || {};
  const seen = new Set<unknown>();
  while (isRecord(spec) && "alias" in spec && !seen.has(spec.alias)) {
    const alias = spec.alias;
    seen.add(alias);
    spec = typeof alias === "string" ? source[alias] || {} : {};
  }
  if (!isRecord(spec)) return {};
  const out: UnknownRecord = {};
  for (const key of RULE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(spec, key)) out[key] = spec[key];
  }
  return out;
}

/** Implements the `firstEntry` helper in the focus parameters module. */
function firstEntry(record: unknown): [string, unknown] {
  if (!isRecord(record)) throw new Error("not a record");
  const entries = Object.entries(record);
  if (entries.length === 0) throw new Error("empty record");
  return entries[0] as [string, unknown];
}

/** Parses the order entry. */
function parseOrderEntry(entry: unknown): KeyOrder | null {
  try {
    if (Array.isArray(entry)) {
      const sync = firstEntry(entry[0])[0];
      const note = firstEntry(entry[1])[0];
      const [key, label] = firstEntry(entry[2]);
      return { key, label, sync: [sync, note] };
    }
    const [key, label] = firstEntry(entry);
    return { key, label };
  } catch {
    return null;
  }
}

/** Implements the `orderKeys` helper in the focus parameters module. */
function orderKeys(order: unknown): KeyOrder[] {
  const keys: KeyOrder[] = [];
  for (const entry of Array.isArray(order) ? order : []) {
    const parsed = parseOrderEntry(entry);
    if (parsed) keys.push(parsed);
  }
  return keys;
}

/** Implements the `displayOf` helper in the focus parameters module. */
function displayOf(param: UnknownRecord): string {
  const display = param.displayType;
  if (typeof display === "string") return display;
  return display === undefined || display === null ? "" : String(display);
}

/** Implements the `parameterItem` helper in the focus parameters module. */
function parameterItem(
  key: string,
  label: unknown,
  sync: [string, string] | undefined,
  param: UnknownRecord,
  controls: unknown,
): ModelParameter {
  const display = displayOf(param);
  const spec = controlRules(controls, display);
  const positions = spec.isDiscrete && Array.isArray(spec.format) ? spec.format : null;
  const hasPositions = positions !== null && positions.length > 0;
  const kind: ModelParameter["kind"] =
    param.valueType === 2 || (positions !== null && positions.length === 2)
      ? "switch"
      : hasPositions
        ? "steps"
        : "knob";
  const item: ModelParameter = {
    id: key,
    name: String(label || (typeof param.name === "string" ? param.name : "") || key),
    min: param.min ?? null,
    max: param.max ?? null,
    default: param.default ?? null,
    display,
    kind,
  };
  if (param.valueType === 0) item.whole = true;
  return item;
}

/** A model's controls, in the order HX Edit lists them. */
export function modelParameters(model: UnknownRecord, order: unknown, controls: unknown): ModelParameter[] {
  const known = new Map<string, UnknownRecord>();
  for (const param of Array.isArray(model.params) ? model.params : []) {
    if (!isRecord(param)) continue;
    const id = typeof param.symbolicID === "string" ? param.symbolicID : "";
    known.set(id, param);
  }
  /** Implements the `usable` helper in the focus parameters module. */
  const usable = (key: string): boolean => {
    const param = known.get(key);
    if (!param) return false;
    return !(
      param["stereo-only"] ||
      key.startsWith("SyncSelect") ||
      key.startsWith("TempoSync") ||
      (HIDDEN as readonly string[]).includes(key)
    );
  };
  const keys = orderKeys(order).filter(
    (entry) => known.has(entry.key) && !(HIDDEN as readonly string[]).includes(entry.key),
  );
  const listed = new Set(keys.map((entry) => entry.key));
  for (const key of known.keys()) {
    if (!listed.has(key) && usable(key)) keys.push({ key, label: undefined });
  }
  const result: ModelParameter[] = [];
  for (const entry of keys) {
    const param = known.get(entry.key);
    if (!param) continue;
    const item = parameterItem(entry.key, entry.label, entry.sync, param, controls);
    if (entry.sync && known.has(entry.sync[0]) && known.has(entry.sync[1])) {
      const note = known.get(entry.sync[1]);
      const min = note && Object.prototype.hasOwnProperty.call(note, "min") ? note.min : 1;
      item.sync = { switch: entry.sync[0], note: entry.sync[1], min };
    }
    result.push(item);
  }
  return result;
}

/** A category colour ("0xB070E0") as RGB, or the neutral tint. */
export function tint(text: unknown): number[] {
  const normalized = String(text ?? "").trim();
  if (!/^[+-]?(?:0[xX])?[0-9a-fA-F]+$/.test(normalized)) return [...NEUTRAL];
  const value = Number.parseInt(normalized, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** Implements the `quote` helper in the focus parameters module. */
function quote(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/** Implements the `pictureUrl` helper in the focus parameters module. */
export function pictureUrl(host: FocusHost, name: string): string {
  return `https://${HOSTS[host]}/${quote(name)}`;
}

/** Implements the `quoteComponent` helper in the focus parameters module. */
export function quoteComponent(value: string): string {
  return quote(value);
}

/** The final path component, accepting either separator. */
export function basename(path: string): string {
  const parts = path.split(/[\\/]/).filter((part) => part.length > 0);
  return parts[parts.length - 1] ?? "";
}
