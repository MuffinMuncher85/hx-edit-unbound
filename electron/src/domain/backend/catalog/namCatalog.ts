// NAM block metadata and catalog helpers from nam_catalog.py. Pure settings/category logic lives here;
// file reading, resource patching and Pillow image work stay for the host.

import { cloneValue, isRecord, recordText, type UnknownRecord } from "./catalogRecord";
import type { FirmwareCapabilityState } from "../../../shared/types/floorFirmware";
import type { SettingsReading } from "../../../shared/types/floorSettings";

export interface NamModelSpec {
  readonly symbol: string;
  readonly id: number;
  readonly name: string;
  readonly load: number;
}

export const NAM_SYMBOL = "HD2_AmpNAMLite";
export const NAM_ID = 380;
const NAM_LITE_MODEL: NamModelSpec = { symbol: NAM_SYMBOL, id: NAM_ID, name: "NAM A2 Lite", load: 36 };
export const NAM_LITE16_MODEL: NamModelSpec = { symbol: "HD2_AmpNAMLite16", id: 516, name: "NAM Lite 16", load: 29.5 };
export const NAM_LITE14_MODEL: NamModelSpec = { symbol: "HD2_AmpNAMLite14", id: 572, name: "NAM Lite 14", load: 27.7 };
export const NAM_PEDAL_MODEL: NamModelSpec = { symbol: "HD2_AmpNAMPedal", id: 768, name: "NAM Pedal", load: 7.5 };
export const NAM_FULL_MODEL: NamModelSpec = { symbol: "HD2_AmpNAMA2Full", id: 383, name: "NAM A2 Full", load: 1 };
export const NAM_ENGINE_MODEL: NamModelSpec = { symbol: "HD2_AmpNAMEngine", id: 517, name: "NAM Engine", load: 75 };
/** The NAM engines: their cost is the firmware's declared one, never measured (focus_view.NAM_ENGINES). */
export const NAM_ENGINES: readonly string[] = [
  "HD2_AmpNAMLite",
  "HD2_AmpNAMPedal",
  "HD2_AmpNAMLite16",
  "HD2_AmpNAMLite14",
  "HD2_AmpNAMA2Full",
  "HD2_AmpNAMEngine",
];
const SIDEBAR_WIDTHS: readonly [number, number] = [220, 600];

const FIRMWARE_NAM_MODELS: readonly NamModelSpec[] = [
  NAM_LITE_MODEL,
  NAM_PEDAL_MODEL,
  NAM_LITE16_MODEL,
  NAM_LITE14_MODEL,
  NAM_FULL_MODEL,
  NAM_ENGINE_MODEL,
];

export const NAM_CATEGORY_GROUPS: readonly { name: string; icon: string }[] = [
  { name: "NAM Amp", icon: "FX_HX_Category_NAM_Amp.png" },
  { name: "NAM Amp + cab", icon: "FX_HX_Category_NAM_AmpCab.png" },
  { name: "NAM Cab", icon: "FX_HX_Category_NAM_Cab.png" },
  { name: "NAM Pedal", icon: "FX_HX_Category_NAM_Pedal.png" },
  { name: "NAM Other", icon: "FX_HX_Category_NAM_Other.png" },
];

const REAL_NAMES_KEY = "realNames";
const REAL_GEAR_ART_KEY = "realGearArt";
const REAL_GEAR_ART_ENV = "HX_EDIT_REAL_GEAR_ART";
const REAL_GEAR_VARIANTS: readonly ("named" | "plain")[] = ["named", "plain"];
const GEAR_CHOICE_KEY = "showGearAs";
export const GEAR_CHOICES: readonly string[] = ["helix-3d", "real-3d", "real-named", "real-plain"];

export interface GearArtSelection {
  folder: string | null;
  variant: "named" | "plain" | null;
}

/** The NAM A2 Lite row(s) for a NAM category, tagged with `index` trailing spaces; sources stay untouched. */
export function namCategoryRows(index: number, models: readonly UnknownRecord[]): UnknownRecord[] {
  return models.map((row) => {
    const copy = cloneValue(row);
    const name = recordText(row, "name") ?? "";
    copy["name\0"] = `${name}${" ".repeat(index)}\0`;
    return copy;
  });
}

/** The file name of a real-gear picture for a render id, without filesystem checks. */
export function realGearPictureName(render: unknown): string | null {
  if (typeof render !== "string" || !render || render.includes("/") || render.includes("\\")) return null;
  return `${render}.png`;
}

/** settings "realGearArt" (or HX_EDIT_REAL_GEAR_ART) as folder/variant; null when unreadable. */
export function chosenGearArt(
  settings: unknown,
  env: Readonly<Record<string, string | undefined>> = {},
): GearArtSelection | null {
  const record = isRecord(settings) ? settings : {};
  let chosen: unknown = env[REAL_GEAR_ART_ENV] || record[REAL_GEAR_ART_KEY];
  if (typeof chosen === "string" && chosen.trimStart().startsWith("{")) {
    try {
      chosen = JSON.parse(chosen) as unknown;
    } catch {
      return null;
    }
  }
  if (isRecord(chosen)) {
    const folder = typeof chosen.folder === "string" && chosen.folder.trim() ? chosen.folder : null;
    const variant = chosen.variant === "named" || chosen.variant === "plain" ? chosen.variant : null;
    return { folder, variant };
  }
  if (typeof chosen === "string" && chosen.trim()) return { folder: chosen, variant: null };
  return { folder: null, variant: null };
}

/** nam_catalog.gear_choice: how gear shows ("helix-3d", "real-3d", "real-named", "real-plain"). */
export function gearChoice(settings: unknown, env: Readonly<Record<string, string | undefined>> = {}): string {
  const record = isRecord(settings) ? settings : {};
  if (record[REAL_NAMES_KEY] !== true) return "helix-3d";
  const said = record[GEAR_CHOICE_KEY];
  if (typeof said === "string" && GEAR_CHOICES.slice(1).includes(said)) return said;
  const art = chosenGearArt(settings, env);
  if (!art || !art.folder) return "real-3d";
  return `real-${art.variant ?? REAL_GEAR_VARIANTS[0]}`;
}

export type ModelNameChoice = "helix" | "real";

const MODEL_NAMES_ID = "0xe8";

/** Reads the Floor's Model Names value (0 = Line 6/default, 1 = real) only from a current complete reading. */
export function floorModelNameChoice(reading: SettingsReading | null): ModelNameChoice | null {
  if (!reading || reading.status !== "current") return null;
  const row = reading.groups
    .flatMap((group) => group.rows)
    .find((item) => item.identifier.toLowerCase() === MODEL_NAMES_ID || item.identifier === "232");
  if (!row || row.permission === "unknown" || row.permission === "missing" || row.permission === "invalid") return null;
  if (row.rawValue === 1) return "real";
  if (row.rawValue === 0) return "helix";
  return null;
}

/** Uses the current Floor name choice first; local settings are only the fallback when no valid reading is known. */
export function modelNameChoice(settings: unknown, floorChoice: ModelNameChoice | null = null): ModelNameChoice {
  if (floorChoice) return floorChoice;
  return isRecord(settings) && settings[REAL_NAMES_KEY] === true ? "real" : "helix";
}

/** Implements the `namPedal` helper in the NAM catalog module. */
export function namPedal(env: Readonly<Record<string, string | undefined>>, settings: unknown): boolean {
  return env.HX_EDIT_NAM_PEDAL === "1" || (isRecord(settings) && settings.namPedal === true);
}

/** Implements the `namLayers` helper in the NAM catalog module. */
export function namLayers(env: Readonly<Record<string, string | undefined>>, settings: unknown): boolean {
  return (
    env.HX_EDIT_NAM_LAYERS === "1" || (isRecord(settings) && settings.namLayers === true) || namPedal(env, settings)
  );
}

/** Exposes only the NAM block rows declared by the current connection, never a remembered firmware shape. */
export function supportedNamModels(state: FirmwareCapabilityState): NamModelSpec[] {
  if (state.status !== "current") return [];
  const symbols = new Set<string>(state.capabilities.namBlocks.map((block) => block.symbol));
  return FIRMWARE_NAM_MODELS.filter((model) => symbols.has(model.symbol));
}

/** Implements the `sidebarWidth` helper in the NAM catalog module. */
export function sidebarWidth(settings: unknown): number {
  if (!isRecord(settings)) return 0;
  const width = settings.sidebarWidth;
  return typeof width === "number" &&
    Number.isInteger(width) &&
    width >= SIDEBAR_WIDTHS[0] &&
    width <= SIDEBAR_WIDTHS[1]
    ? width
    : 0;
}
