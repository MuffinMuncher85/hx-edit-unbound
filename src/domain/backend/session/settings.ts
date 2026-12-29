// Pure workbench.py helpers: pins, prefs, layout choices, library edits and Floor actions.

import { isRecord, type UnknownRecord } from "../catalog/catalogRecord";
import { GEARS, INSTRUMENTS, UPLOADED_PATTERN, isGearName, isInstrumentName } from "../library/constants";

export const SETTING = "workbench";
export const PINS = "presetPins";
export const SETLISTS = 8;
export const PRESETS = 128;
export const PREFS = "workbenchPrefs";
export const LAYOUT = "workbenchLayout";
export const LAYOUTS = ["workbench", "classicplus", "stage"] as const;
export const SCENE_PIN = "workbenchScenePin";

export const CAPTURE_TABS: Readonly<Record<string, readonly string[]>> = {
  Amp: ["NAM Amp", "NAM Amp + cab"],
  Preamp: ["NAM Amp"],
  Cab: ["NAM Cab"],
  Distortion: ["NAM Pedal"],
  Dynamics: ["NAM Pedal"],
};
export const TOOLS = ["level", "look", "library"] as const;
export const SESSION_PAGES = ["level", "library"] as const;
export const LEVEL_COMMANDS = [
  "levelOpen",
  "levelScan",
  "levelApply",
  "levelUndo",
  "levelGuitar",
  "levelGuitarRemove",
  "levelCancel",
] as const;
export const VERSION_KEYS = ["original", "pedal", "light16", "light14"] as const;
export const LIGHT_LAYERS = ["23", "20", "16", "14"] as const;
export const LIGHT_QUALITIES = ["quick", "standard", "deep"] as const;
export const CAPTURE_ID = /^[0-9a-f]{64}$/;
export const LEVEL_KEY = /^[^:]{0,4}:\d{1,3}:[^\n]{0,40}:\d{1,2}$/;
export const LIBRARY_EDITS = ["gear", "instrument", "icon", "iconDelete", "remove", "openSource"] as const;
export const CHOOSE = ["nam", "namFolder", "picture", "export"] as const;
export const TONE3000_HOSTS = ["www.tone3000.com", "tone3000.com"] as const;

/** Checks whether the value is a whole. */
function isWhole(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

/** Implements the `roundOne` helper in the settings module. */
export function roundOne(value: number): number {
  const scaled = value * 10;
  const floor = Math.floor(scaled);
  const fraction = Math.abs(scaled - floor);
  if (Math.abs(fraction - 0.5) < 1e-9) {
    return (floor % 2 === 0 ? floor : floor + 1) / 10;
  }
  return Math.round(scaled) / 10;
}

/** workbench.pinned: the valid "setlist:number" pins kept in settings.json. */
export function pinned(settings: unknown): string[] {
  const found = isRecord(settings) ? settings[PINS] : undefined;
  const keep: string[] = [];
  for (const item of Array.isArray(found) ? found : []) {
    const parts = typeof item === "string" ? item.split(":") : [];
    if (parts.length !== 2 || !parts.every((part) => /^\d+$/.test(part))) continue;
    const setlist = Number(parts[0]);
    const number = Number(parts[1]);
    if (setlist >= SETLISTS || number >= PRESETS) continue;
    const key = `${setlist}:${number}`;
    if (!keep.includes(key)) keep.push(key);
  }
  return keep;
}

/** workbench.pins_after: the pins after the page's {setlist, number, on}, or null for a bad request. */
export function pinsAfter(settings: unknown, value: unknown): string[] | null {
  if (!isRecord(value)) return null;
  const { setlist, number, on } = value;
  if (!isWhole(setlist) || !isWhole(number) || typeof on !== "boolean") return null;
  if (setlist < 0 || setlist >= SETLISTS || number < 0 || number >= PRESETS) return null;
  const key = `${setlist}:${number}`;
  const pins = pinned(settings);
  if (on) return pins.includes(key) ? pins : [...pins, key];
  return pins.filter((item) => item !== key);
}

/** Implements the `validCustom` helper in the settings module. */
function validCustom(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= -60 && value <= 0 ? value : null;
}

/** Implements the `validOffset` helper in the settings module. */
function validOffset(record: UnknownRecord): { dB: number; when: string } | null {
  const db = record.dB;
  if (typeof db !== "number" || !db || db < -12 || db > 12) return null;
  return {
    dB: roundOne(db),
    when: record.when ? String(record.when).slice(0, 40) : "",
  };
}

/** Implements the `levelsPrefs` helper in the settings module. */
function levelsPrefs(levels: UnknownRecord): Record<string, unknown> {
  const target = levels.target;
  const kept: Record<string, unknown> = {
    metric: levels.metric === "peak" ? "peak" : "lufs",
    target: typeof target === "string" && /^(?:middle|custom|preset:\d{1,3})$/.test(target) ? target : "middle",
    custom: validCustom(levels.custom),
    snapshots:
      typeof levels.snapshots === "string" && ["all", "4", "1"].includes(levels.snapshots) ? levels.snapshots : "all",
    signal: typeof levels.signal === "string" ? levels.signal.slice(0, 64) : "",
    offsets: {} as Record<string, unknown>,
  };
  const offsets = isRecord(levels.offsets) ? levels.offsets : {};
  const keptOffsets = kept.offsets as Record<string, unknown>;
  for (const [key, value] of Object.entries(offsets).slice(0, 2000)) {
    if (!LEVEL_KEY.test(key) || !isRecord(value)) continue;
    const offset = validOffset(value);
    if (offset) keptOffsets[key] = offset;
  }
  return kept;
}

/** workbench.prefs: the Workbench's kept choices, leaving out malformed fields. */
export function prefs(settings: unknown): { levels: Record<string, unknown> } {
  const found = isRecord(settings) ? settings[PREFS] : undefined;
  const levels = isRecord(found) && isRecord(found.levels) ? found.levels : {};
  return { levels: levelsPrefs(levels) };
}

/** workbench.prefs_after: the prefs after the page's {levels: {...}}, or null for a bad request. */
export function prefsAfter(settings: unknown, value: unknown): { levels: Record<string, unknown> } | null {
  if (!isRecord(value) || !isRecord(value.levels)) return null;
  return prefs({ [PREFS]: { levels: value.levels } });
}

/** workbench.layout_of: the stored Workbench layout, or "workbench". */
export function layoutOf(settings: unknown): string {
  const found = isRecord(settings) ? settings[LAYOUT] : undefined;
  return typeof found === "string" && (LAYOUTS as readonly string[]).includes(found) ? found : "workbench";
}

/** workbench.checked_layout: a layout the page may choose, or null. */
export function checkedLayout(value: unknown): string | null {
  return typeof value === "string" && (LAYOUTS as readonly string[]).includes(value) ? value : null;
}

/** workbench.scene_pin_of: whether Rig on stage keeps one scene for the preset. */
export function scenePinOf(settings: unknown): boolean {
  const found = isRecord(settings) ? settings[SCENE_PIN] : undefined;
  return typeof found === "boolean" ? found : true;
}

/** workbench.checked_scene_pin: a scene-pin state the page may choose, or null. */
export function checkedScenePin(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

/** workbench.setting_on: whether the Workbench is shown at launch. */
export function settingOn(settings: unknown): boolean {
  return !(isRecord(settings) && settings[SETTING] === false);
}

/** Implements the `validIconChoice` helper in the settings module. */
function validIconChoice(choice: unknown): choice is string | null | undefined {
  return (
    choice === "" || choice === null || choice === undefined || (typeof choice === "string" && choice.length <= 40)
  );
}

/** Checks the icon update. */
function checkIconUpdate(identity: string, choice: unknown): [string, string, unknown] | null {
  if (!validIconChoice(choice)) return null;
  return ["icon", identity, choice || ""];
}

/** Checks the open source. */
function checkOpenSource(entries: Record<string, unknown>, identity: string): [string, string, unknown] | null {
  const entry = isRecord(entries[identity]) ? entries[identity] : {};
  const source = String(entry.source ?? "");
  const found = /^https:\/\/([^/?#]+)/.exec(source);
  if (!found || !(TONE3000_HOSTS as readonly string[]).includes(found[1] ?? "")) return null;
  return ["openSource", identity, source];
}

/** workbench.checked_library: a page library edit as (do, capture id, value), or null. */
export function checkedLibrary(
  value: unknown,
  entries: Record<string, unknown>,
): [string, string | null, unknown] | null {
  if (!isRecord(value) || typeof value.do !== "string" || !(LIBRARY_EDITS as readonly string[]).includes(value.do))
    return null;
  const doing = value.do;
  const identity = value.id;
  const choice = value.value;
  if (doing === "iconDelete") {
    return typeof choice === "string" && UPLOADED_PATTERN.test(choice) ? [doing, null, choice] : null;
  }
  if (typeof identity !== "string" || !(identity in entries)) return null;
  if (doing === "gear") return isGearName(choice) ? [doing, identity, choice] : null;
  if (doing === "instrument") {
    return choice === "" || choice === null || isInstrumentName(choice) ? [doing, identity, choice || ""] : null;
  }
  if (doing === "icon") return checkIconUpdate(identity, choice);
  if (doing === "openSource") return checkOpenSource(entries, identity);
  return [doing, identity, null];
}

/** workbench.checked_floor: a library Floor action as its action string, or null. */
export function checkedFloor(value: unknown, entries: Record<string, unknown>): string | null {
  if (!isRecord(value)) return null;
  const doing = value.do;
  const argument = value.arg;
  if (doing === "load" || doing === "use" || doing === "pick") {
    return typeof argument === "string" && CAPTURE_ID.test(argument) && argument in entries
      ? `${doing}:${argument}`
      : null;
  }
  if (doing === "end") return "end";
  if (doing === "replace") {
    return isWhole(argument) && argument >= 1 && argument <= 128 ? `replace:${argument}` : null;
  }
  if (
    [
      "listenStop",
      "optimizeCancel",
      "lightCancel",
      "toolsDownload",
      "toolsCancel",
      "toolsDismiss",
      "toolsRemove",
    ].includes(String(doing))
  )
    return String(doing);
  const key = value.key;
  if (typeof argument !== "string" || !CAPTURE_ID.test(argument) || !(argument in entries)) return null;
  if (
    ["versionDefault", "useVersion", "listen"].includes(String(doing)) &&
    typeof key === "string" &&
    (VERSION_KEYS as readonly string[]).includes(key)
  ) {
    return `${String(doing)}:${argument}:${key}`;
  }
  if (
    doing === "versionRemove" &&
    typeof key === "string" &&
    (VERSION_KEYS.slice(1) as readonly string[]).includes(key)
  ) {
    return `${doing}:${argument}:${key}`;
  }
  if (doing === "floorRemove" && typeof key === "string" && (VERSION_KEYS as readonly string[]).includes(key)) {
    return `${doing}:${argument}:${key}`;
  }
  if (doing === "optimize" && typeof key === "string" && (VERSION_KEYS.slice(1) as readonly string[]).includes(key)) {
    return `${doing}:${argument}:${key}`;
  }
  if (doing === "light" && typeof key === "string") {
    const [layers, quality] = key.split(":");
    if (
      layers &&
      quality &&
      (LIGHT_LAYERS as readonly string[]).includes(layers) &&
      (LIGHT_QUALITIES as readonly string[]).includes(quality)
    ) {
      return `${doing}:${argument}:${layers}:${quality}`;
    }
  }
  return null;
}

export { GEARS, INSTRUMENTS };
