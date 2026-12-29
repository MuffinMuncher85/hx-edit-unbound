// Pure parts of floor_store.py: the Floor look store's format constants and background assignment.

import { isRecord } from "../catalog/catalogRecord";

export const FLOOR_STORE_FORMAT = 1;
export const NAM_PRESET_IDS = [380] as const;
export const PICTURE_SIZE = 256;
export const ICON_SIZE = 36;
export const ICON_MAX = 44;
export const FLOOR_STORE_FILE = "floor-store.json";

export const DEFAULT_ASSIGN = {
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
} as const;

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

export interface FloorAssignment {
  scenes: string[];
  default: string;
  category: Record<string, string>;
  preset: Record<string, never>;
}

/**
 * The file's backgrounds.assign from the page's choice {default, category: {name: scene}}:
 * only scenes this editor has, only the Floor's categories; scenes are the ones used, each once.
 */
export function assignment(choice: unknown, knownScenes: Iterable<string>): FloorAssignment {
  const known = new Set(knownScenes);
  const record = isRecord(choice) ? choice : {};
  const chosenDefault = record.default;
  const fallback =
    chosenDefault === undefined || typeof chosenDefault !== "string" || !known.has(chosenDefault)
      ? DEFAULT_ASSIGN.default
      : chosenDefault;
  const category = chosenCategory(record.category, known);
  const used = [...new Set([fallback, ...Object.values(category)])];
  return { scenes: used, default: fallback, category, preset: {} };
}

/** Implements the `chosenCategory` helper in the floor store module. */
function chosenCategory(value: unknown, known: ReadonlySet<string>): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(value)) return out;
  for (const [name, scene] of Object.entries(value)) {
    if (!(name in CATEGORY_LABELS) || typeof scene !== "string" || !known.has(scene)) continue;
    out[name] = scene;
  }
  return out;
}
