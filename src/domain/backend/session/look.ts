// Pure Focus-look helpers from focus_view.py: preset looks, the look panel's view and one requested change.

import { CATEGORY_LABELS, DEFAULT_ASSIGN, focusAssignment, type FocusAssignment } from "../catalog/focusParameters";
import { isRecord, type UnknownRecord } from "../catalog/catalogRecord";
import { clone } from "./bytes";

export const LOOKS_KEY = "presetLooks";
export const PRESET_KEY = /^(\d{1,2}):(\d{1,3})$/;
export const SCENE_ID = /^[a-z0-9_]{1,40}$/;
export const SLOT_KEY = /^slot:(\d{1,3})$/;
export const MODEL_KEY = /^[A-Za-z0-9_]{1,64}$/;
export const PICTURE_ID = /^(?:model|capture):[A-Za-z0-9_. -]{1,80}$/;
export const FLOOR_ASKS = ["refresh", "send", "apply", "check", "use", "artGet", "artStop", "restarted"] as const;
export const ART_VARIANTS = ["named", "plain", "captures"] as const;
export const GEAR_CHOICES = ["helix-3d", "real-3d", "real-named", "real-plain"] as const;

export interface LookChoice {
  scene?: string;
  picture?: string;
}

export interface PresetLook {
  name: string;
  scene?: string;
  blocks: Record<string, LookChoice>;
}

export type SceneSet = Readonly<Record<string, unknown>>;
export type ModelMap = Readonly<Record<string, UnknownRecord>>;

/** Checks whether two values refer to the same value. */
function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    return left.every((item, index) => sameValue(item, right[index]));
  }
  if (!isRecord(left) || !isRecord(right)) return false;
  const leftKeys = Object.keys(left);
  if (leftKeys.length !== Object.keys(right).length) return false;
  return leftKeys.every((key) => Object.prototype.hasOwnProperty.call(right, key) && sameValue(left[key], right[key]));
}

/** Checks whether the value is a block key. */
function isBlockKey(key: unknown): key is string {
  if (typeof key !== "string") return false;
  const slot = SLOT_KEY.exec(key);
  if (slot) {
    const number = Number(slot[1]);
    return number >= 1 && number <= 128;
  }
  return MODEL_KEY.test(key);
}

/** Implements the `keepChoice` helper in the look module. */
function keepChoice(value: unknown): LookChoice {
  if (!isRecord(value)) return {};
  const kept: LookChoice = {};
  if (typeof value.scene === "string" && SCENE_ID.test(value.scene)) kept.scene = value.scene;
  if (typeof value.picture === "string" && PICTURE_ID.test(value.picture)) kept.picture = value.picture;
  return kept;
}

/** focus_view.preset_looks: the looks kept in settings.json, malformed values left out. */
export function presetLooks(settings: unknown): Record<string, PresetLook> {
  const stored = isRecord(settings) ? settings[LOOKS_KEY] : undefined;
  const looks: Record<string, PresetLook> = {};
  if (!isRecord(stored)) return looks;
  for (const [key, value] of Object.entries(stored)) {
    const where = PRESET_KEY.exec(key);
    if (!where || Number(where[1]) > 31 || Number(where[2]) > 127 || !isRecord(value)) continue;
    const entry = storedLook(value);
    if (entry) looks[`${Number(where[1])}:${Number(where[2])}`] = entry;
  }
  return looks;
}

/** Implements the `storedLook` helper in the look module. */
function storedLook(value: UnknownRecord): PresetLook | null {
  const blocks = isRecord(value.blocks) ? value.blocks : {};
  const entry: PresetLook = {
    name: String(value.name ?? "").slice(0, 32),
    blocks: {},
  };
  for (const [block, choice] of Object.entries(blocks)) {
    if (!isBlockKey(block)) continue;
    const kept = keepChoice(choice);
    if (Object.keys(kept).length > 0) entry.blocks[block] = kept;
  }
  if (typeof value.scene === "string" && SCENE_ID.test(value.scene)) entry.scene = value.scene;
  if (entry.scene === undefined && Object.keys(entry.blocks).length === 0) return null;
  return entry;
}

/** Implements the `kindScene` helper in the look module. */
function kindScene(assign: FocusAssignment, kind: string, scenes: SceneSet): string | null {
  const chosen = assign.category[kind];
  if (chosen && chosen in scenes) return chosen;
  return assign.default in scenes ? assign.default : null;
}

/** focus_view.tidy_looks: drop choices that only restate the default they would have anyway. */
export function tidyLooks(
  looks: Record<string, PresetLook>,
  assign: FocusAssignment,
  scenes: SceneSet,
  models: ModelMap,
): Record<string, PresetLook> {
  for (const key of Object.keys(looks)) {
    const entry = looks[key];
    if (!entry) continue;
    if (!tidyEntry(entry, assign, scenes, models)) delete looks[key];
  }
  return looks;
}

/** Implements the `tidyEntry` helper in the look module. */
function tidyEntry(entry: PresetLook, assign: FocusAssignment, scenes: SceneSet, models: ModelMap): boolean {
  const whole = entry.scene && entry.scene in scenes ? entry.scene : null;
  for (const block of Object.keys(entry.blocks)) {
    const own = entry.blocks[block];
    if (!own) continue;
    const kind = SLOT_KEY.test(block) ? "amp" : String(models[block]?.key ?? "");
    if (own.scene !== undefined && own.scene === (whole ?? kindScene(assign, kind, scenes))) delete own.scene;
    if (Object.keys(own).length === 0) delete entry.blocks[block];
  }
  return entry.scene !== undefined || Object.keys(entry.blocks).length > 0;
}

/** Implements the `sceneAssignment` helper in the look module. */
function sceneAssignment(choice: unknown, known: readonly string[]): Record<string, unknown> {
  const source = isRecord(choice) ? choice : {};
  const set = new Set(known);
  const fallback =
    typeof source.default === "string" && set.has(source.default) ? source.default : DEFAULT_ASSIGN.default;
  const category: Record<string, string> = {};
  const chosen = isRecord(source.category) ? source.category : {};
  for (const [name, scene] of Object.entries(chosen)) {
    if (name in CATEGORY_LABELS && typeof scene === "string" && set.has(scene)) category[name] = scene;
  }
  const used: string[] = [];
  for (const scene of [fallback, ...Object.values(category)]) {
    if (!used.includes(scene)) used.push(scene);
  }
  return { scenes: used, default: fallback, category, preset: {} };
}

/** focus_view.look_view: the defaults, the tool's factory assignment and every preset's look. */
export function lookView(settings: unknown): Record<string, unknown> {
  return {
    assign: focusAssignment(settings),
    factory: { default: DEFAULT_ASSIGN.default, category: { ...DEFAULT_ASSIGN.category } },
    categories: Object.entries(CATEGORY_LABELS).map(([key, label]) => [key, label]),
    presets: presetLooks(settings),
  };
}

/** Implements the `sceneChoice` helper in the look module. */
function sceneChoice(value: unknown, scenes: SceneSet): string | null {
  return typeof value === "string" && SCENE_ID.test(value) && value in scenes ? value : null;
}

/** Implements the `changeDefault` helper in the look module. */
function changeDefault(
  settings: UnknownRecord,
  change: UnknownRecord,
  scenes: SceneSet,
  kept: LookKeeper,
): Record<string, unknown> {
  const look = isRecord(settings.floorLook) ? clone(settings.floorLook) : {};
  if (change.reset === true) {
    delete look.assign;
    return kept({ floorLook: look });
  }
  const chosen = sceneChoice(change.scene, scenes);
  const category = change.category;
  const validKind = category === "default" || (typeof category === "string" && category in CATEGORY_LABELS);
  if (!chosen || !validKind) return {};
  const now = focusAssignment(settings);
  if (category === "default") now.default = chosen;
  else if (typeof category === "string") now.category[category] = chosen;
  look.assign = sceneAssignment(now, Object.keys(scenes));
  return kept({ floorLook: look });
}

type LookKeeper = (extra?: Record<string, unknown>) => Record<string, unknown>;

/** Implements the `presetTarget` helper in the look module. */
function presetTarget(change: UnknownRecord, preset: unknown): { key: string; name: string } | null {
  if (!isRecord(preset) || !isRecord(change.preset)) return null;
  const setlist = preset.setlist;
  const number = preset.number;
  if (
    typeof setlist !== "number" ||
    typeof number !== "number" ||
    !Number.isInteger(setlist) ||
    !Number.isInteger(number) ||
    setlist < 0 ||
    setlist > 31 ||
    number < 0 ||
    number > 127
  )
    return null;
  if (change.preset.setlist !== setlist || change.preset.number !== number) return null;
  return { key: `${setlist}:${number}`, name: String(preset.name ?? "").slice(0, 32) };
}

/** Implements the `changePreset` helper in the look module. */
function changePreset(
  change: UnknownRecord,
  preset: unknown,
  looks: Record<string, PresetLook>,
  scenes: SceneSet,
  pictures: SceneSet,
  models: ModelMap,
  kept: LookKeeper,
): Record<string, unknown> | null {
  const target = presetTarget(change, preset);
  if (!target) return {};
  const { key, name } = target;
  const saved = looks[key];
  if (change.scope === "preset" && change.adopt === true) {
    if (!saved || saved.name === name) return {};
    saved.name = name;
    return kept();
  }
  if (change.scope === "preset" && change.clear === true) {
    if (!(key in looks)) return {};
    delete looks[key];
    return kept();
  }
  const entry: PresetLook = saved && saved.name === name ? saved : { name, blocks: {} };
  if (change.scope === "preset") {
    if (!("scene" in change) || (change.scene !== null && !sceneChoice(change.scene, scenes))) return {};
    if (change.scene === null) delete entry.scene;
    else entry.scene = change.scene as string;
  } else if (!changeBlock(entry, change, scenes, pictures, models)) {
    return {};
  }
  if (entry.scene !== undefined || Object.keys(entry.blocks).length > 0) looks[key] = entry;
  else delete looks[key];
  return kept();
}

/** Implements the `changeBlock` helper in the look module. */
function changeBlock(
  entry: PresetLook,
  change: UnknownRecord,
  scenes: SceneSet,
  pictures: SceneSet,
  models: ModelMap,
): boolean {
  const block = change.key;
  if (!isBlockKey(block)) return false;
  const slot = SLOT_KEY.exec(block);
  if (!slot && !(block in models)) return false;
  const own: LookChoice = { ...(entry.blocks[block] ?? {}) };
  let touched = false;
  if ("scene" in change) {
    if (change.scene !== null && !sceneChoice(change.scene, scenes)) return false;
    touched = true;
    if (change.scene === null) delete own.scene;
    else own.scene = change.scene as string;
  }
  if ("picture" in change) {
    if (change.picture !== null && !(typeof change.picture === "string" && change.picture in pictures)) return false;
    touched = true;
    if (change.picture === null) delete own.picture;
    else own.picture = change.picture as string;
  }
  if (!touched) return false;
  if (Object.keys(own).length > 0) entry.blocks[block] = own;
  else delete entry.blocks[block];
  return true;
}

/** focus_view.look_change: the settings.json keys one Change-look request saves ({} when refused). */
export function lookChange(
  settings: unknown,
  change: unknown,
  preset: unknown,
  scenes: SceneSet,
  pictures: SceneSet,
  models: ModelMap,
): Record<string, unknown> {
  const current = isRecord(settings) ? settings : {};
  if (!isRecord(change)) return {};
  const before = presetLooks(current);
  const looks = tidyLooks(presetLooks(current), focusAssignment(current), scenes, models);
  /** Implements the `kept` helper in the look module. */
  const kept: LookKeeper = (extra) => {
    const changed = { ...(extra ?? {}) };
    const after = tidyLooks(looks, focusAssignment({ ...current, ...changed }), scenes, models);
    if (!sameValue(after, before)) changed[LOOKS_KEY] = after;
    return changed;
  };
  if (change.scope === "default") return changeDefault(current, change, scenes, kept);
  if (change.scope !== "block" && change.scope !== "preset") return {};
  return changePreset(change, preset, looks, scenes, pictures, models, kept) ?? {};
}

/** focus_view.checked_floor_ask: Floor look's Art-packs request as (do, argument), or null. */
export function checkedFloorAsk(value: unknown): [string, string | null] | null {
  if (!isRecord(value) || typeof value.do !== "string") return null;
  const doing = value.do;
  if (!(FLOOR_ASKS as readonly string[]).includes(doing)) return null;
  if (doing === "artGet") {
    return typeof value.variant === "string" && (ART_VARIANTS as readonly string[]).includes(value.variant)
      ? ["artGet", value.variant]
      : null;
  }
  if (doing === "use") {
    return typeof value.choice === "string" && (GEAR_CHOICES as readonly string[]).includes(value.choice)
      ? ["use", value.choice]
      : null;
  }
  return [doing, null];
}

/** focus_view.floor_view: Art-pack state reduced to JSON-carrying data. */
export function floorView(state: unknown): Record<string, unknown> {
  if (!isRecord(state)) return {};
  try {
    const found: unknown = JSON.parse(JSON.stringify(state));
    return isRecord(found) ? found : {};
  } catch {
    return {};
  }
}
