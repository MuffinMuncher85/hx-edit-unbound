// Pure record validation and the in-memory state of floor_memory.py (persistence stays in the host).

import { isRecord } from "../catalog/catalogRecord";

const BLOCK = /^block\d{1,2}$/;
const CONTENT = /^[0-9a-f]{64}$/;
const ICON = /^[a-z0-9_]{0,40}$/;
const NAME_LIMIT = 255;
const PREVIEWS = 32;

export interface FloorPreview {
  dsp: number;
  block: string;
  originalSlot: number;
  name: string;
}

export interface FloorPresetUsage {
  setlist: number;
  preset: number;
  name: string;
  slots: number[] | null;
  seen?: string;
}

export interface FloorSlotEntry {
  name: string;
  contentId: string | null;
}

/** Returns the text name. */
function textName(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= NAME_LIMIT && !value.includes("\0");
}

/** Returns the slot value. */
function slotValue(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 127;
}

/** Returns the favorite name. */
function favoriteName(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 64 && !value.includes("\0");
}

/** Implements the `favoriteSlot` helper in the floor memory module. */
function favoriteSlot(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 128;
}

/** Returns the side value. */
function sideValue(category: unknown, value: unknown): boolean {
  return (
    typeof category === "string" &&
    category.length > 0 &&
    category.length <= 40 &&
    !category.includes("\0") &&
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 999
  );
}

/** Implements the `validLook` helper in the floor memory module. */
export function validLook(value: unknown): value is { slot: number; group: number; icon: string } {
  return (
    isRecord(value) &&
    favoriteSlot(value.slot) &&
    typeof value.group === "number" &&
    Number.isInteger(value.group) &&
    value.group >= 1 &&
    value.group <= 5 &&
    typeof value.icon === "string" &&
    ICON.test(value.icon)
  );
}

/** Implements the `presetUsage` helper in the floor memory module. */
export function presetUsage(value: unknown): FloorPresetUsage | null {
  if (!isRecord(value)) return null;
  const { setlist, preset, name, slots } = value;
  if (typeof setlist !== "number" || !Number.isInteger(setlist) || setlist < 0 || setlist > 31) return null;
  if (typeof preset !== "number" || !Number.isInteger(preset) || preset < 0 || preset > 255) return null;
  if (typeof name !== "string" || name.length > 48 || name.includes("\0")) return null;
  if (slots !== null && slots !== undefined && !(Array.isArray(slots) && slots.every(slotValue))) return null;
  return {
    setlist,
    preset,
    name,
    slots: Array.isArray(slots) ? [...new Set(slots)].sort((a, b) => a - b) : null,
  };
}

/** Implements the `previewRecord` helper in the floor memory module. */
export function previewRecord(value: unknown): FloorPreview | null {
  if (!isRecord(value)) return null;
  const { dsp, block, originalSlot, name } = value;
  if (dsp !== 0 && dsp !== 1) return null;
  if (typeof block !== "string" || !BLOCK.test(block)) return null;
  if (!slotValue(originalSlot) || !textName(name) || name.length > 64) return null;
  return { dsp, block, originalSlot, name };
}

/** Implements the `validSlotEntry` helper in the floor memory module. */
function validSlotEntry(slot: unknown, entry: unknown): entry is FloorSlotEntry {
  if (!slotValue(slot) || !isRecord(entry) || !textName(entry.name)) return false;
  return (
    entry.contentId === null ||
    entry.contentId === undefined ||
    (typeof entry.contentId === "string" && CONTENT.test(entry.contentId))
  );
}

/** Implements the `previewEqual` helper in the floor memory module. */
function previewEqual(left: FloorPreview | null, right: FloorPreview | null): boolean {
  if (left === null || right === null) return left === right;
  return (
    left.dsp === right.dsp &&
    left.block === right.block &&
    left.originalSlot === right.originalSlot &&
    left.name === right.name
  );
}

/** Implements the `today` helper in the floor memory module. */
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export class FloorMemoryModel {
  private previewValue: FloorPreview | null = null;
  private readonly slotValues = new Map<number, FloorSlotEntry>();
  private readonly presetValues = new Map<string, FloorPresetUsage>();
  private readonly sideValues = new Map<string, number>();
  private readonly favoriteValues = new Map<string, number>();
  private readonly lookValues = new Map<string, { slot: number; group: number; icon: string }>();
  private readonly previewNames = new Map<string, string>();

  /** Initializes the FloorMemoryModel instance and its dependencies. */
  constructor(data?: unknown) {
    if (!isRecord(data)) return;
    this.previewValue = previewRecord(data.preview);
    this.loadSlots(data.slots);
    this.loadPresets(data.presets);
    this.loadPickerSides(data.pickerSides);
    this.loadFavorites(data.favoriteSlots, data.favoriteLooks);
    this.loadPreviewNames(data.previewNames);
  }

  /** Loads the picker sides. */
  private loadPickerSides(raw: unknown): void {
    if (!isRecord(raw)) return;
    for (const [key, value] of Object.entries(raw)) {
      if (sideValue(key, value)) this.sideValues.set(key, value as number);
    }
  }

  /** Loads the favorites. */
  private loadFavorites(slots: unknown, looks: unknown): void {
    this.loadFavoriteSlots(slots);
    if (!isRecord(looks)) return;
    for (const [name, look] of Object.entries(looks)) {
      if (this.favoriteValues.has(name) && validLook(look)) this.lookValues.set(name, look);
    }
  }

  /** Loads the favorite slots. */
  private loadFavoriteSlots(raw: unknown): void {
    if (!isRecord(raw)) return;
    for (const [name, slot] of Object.entries(raw)) {
      if (favoriteName(name) && favoriteSlot(slot)) this.favoriteValues.set(name, slot);
    }
  }

  /** Loads the preview names. */
  private loadPreviewNames(raw: unknown): void {
    if (!isRecord(raw)) return;
    for (const [name, when] of Object.entries(raw).slice(-PREVIEWS)) {
      if (textName(name) && name.length <= 64 && typeof when === "string" && when.length <= 10) {
        this.previewNames.set(name, when);
      }
    }
  }

  /** Loads the slots. */
  private loadSlots(raw: unknown): void {
    if (!isRecord(raw)) return;
    for (const [key, entry] of Object.entries(raw)) {
      const slot = Number(key);
      if (!Number.isInteger(slot) || !validSlotEntry(slot, entry)) continue;
      this.slotValues.set(slot, { name: entry.name, contentId: entry.contentId ?? null });
    }
  }

  /** Loads the presets. */
  private loadPresets(raw: unknown): void {
    if (!isRecord(raw)) return;
    for (const entry of Object.values(raw)) {
      const record = presetUsage(entry);
      if (!record) continue;
      record.seen = isRecord(entry) && typeof entry.seen === "string" ? entry.seen : "";
      this.presetValues.set(`${record.setlist}:${record.preset}`, record);
    }
  }

  /** Implements the `preview` helper in the floor memory module. */
  preview(): FloorPreview | null {
    return this.previewValue ? { ...this.previewValue } : null;
  }

  /** Implements the `slots` helper in the floor memory module. */
  slots(): [number, string, string | null][] {
    return [...this.slotValues.entries()]
      .sort(([left], [right]) => left - right)
      .map(([slot, entry]) => [slot, entry.name, entry.contentId]);
  }

  /** Implements the `sides` helper in the floor memory module. */
  sides(): Record<string, number> {
    return Object.fromEntries(this.sideValues);
  }

  /** Implements the `favorites` helper in the floor memory module. */
  favorites(): Record<string, number> {
    return Object.fromEntries(this.favoriteValues);
  }

  /** Implements the `looks` helper in the floor memory module. */
  looks(): Record<string, { slot: number; group: number; icon: string }> {
    return Object.fromEntries(this.lookValues);
  }

  /** Implements the `previews` helper in the floor memory module. */
  previews(): Record<string, string> {
    return Object.fromEntries(this.previewNames);
  }

  /** Implements the `presets` helper in the floor memory module. */
  presets(): [number, number, string, number[] | null][] {
    return [...this.presetValues.values()]
      .sort((left, right) => left.setlist - right.setlist || left.preset - right.preset)
      .map((entry) => [entry.setlist, entry.preset, entry.name, entry.slots]);
  }

  /** Implements the `ownPreview` helper in the floor memory module. */
  private ownPreview(name: unknown): boolean {
    if (!textName(name) || name.length > 64 || this.previewNames.has(name)) return false;
    this.previewNames.set(name, today());
    while (this.previewNames.size > PREVIEWS) {
      const oldest = this.previewNames.keys().next().value;
      if (oldest === undefined) break;
      this.previewNames.delete(oldest);
    }
    return true;
  }

  /** Implements the `receive` helper in the floor memory module. */
  receive(payload: unknown): boolean {
    if (!isRecord(payload)) return false;
    switch (payload.type) {
      case "pickerSide":
        return this.receivePickerSide(payload);
      case "favoriteSlot":
        return this.receiveFavoriteSlot(payload);
      case "favoriteLook":
        return this.receiveFavoriteLook(payload);
      case "presetUsage":
        return this.receivePresetUsage(payload);
      case "previewOwned":
        this.ownPreview(payload.name);
        return true;
      case "tonePreviewState":
        return this.receivePreview(payload);
      case "slotMemory":
        return this.receiveSlotMemory(payload);
      default:
        return false;
    }
  }

  /** Implements the `receivePickerSide` helper in the floor memory module. */
  private receivePickerSide(payload: Record<string, unknown>): boolean {
    if (sideValue(payload.category, payload.value)) {
      this.sideValues.set(payload.category as string, payload.value as number);
    }
    return true;
  }

  /** Implements the `receiveFavoriteSlot` helper in the floor memory module. */
  private receiveFavoriteSlot(payload: Record<string, unknown>): boolean {
    const { name, slot } = payload;
    if (favoriteName(name) && (slot === null || favoriteSlot(slot))) {
      if (slot === null) {
        this.favoriteValues.delete(name);
        this.lookValues.delete(name);
      } else {
        this.favoriteValues.set(name, slot);
      }
    }
    return true;
  }

  /** Implements the `receiveFavoriteLook` helper in the floor memory module. */
  private receiveFavoriteLook(payload: Record<string, unknown>): boolean {
    const { name, look } = payload;
    if (favoriteName(name) && validLook(look) && this.favoriteValues.has(name)) {
      this.lookValues.set(name, { slot: look.slot, group: look.group, icon: look.icon });
    }
    return true;
  }

  /** Implements the `receivePresetUsage` helper in the floor memory module. */
  private receivePresetUsage(payload: Record<string, unknown>): boolean {
    const record = presetUsage(payload);
    if (record) {
      record.seen = today();
      this.presetValues.set(`${record.setlist}:${record.preset}`, record);
    }
    return true;
  }

  /** Implements the `receivePreview` helper in the floor memory module. */
  private receivePreview(payload: Record<string, unknown>): boolean {
    const record = previewRecord(payload.state);
    const owned = record !== null && this.ownPreview(record.name);
    if (previewEqual(record, this.previewValue) && !owned) return true;
    this.previewValue = record;
    return true;
  }

  /** Implements the `receiveSlotMemory` helper in the floor memory module. */
  private receiveSlotMemory(payload: Record<string, unknown>): boolean {
    if (!slotValue(payload.slot)) return true;
    if (payload.forget === true) {
      this.slotValues.delete(payload.slot);
      return true;
    }
    const entry = { name: payload.name, contentId: payload.contentId ?? null };
    if (!validSlotEntry(payload.slot, entry)) return true;
    const existing = this.slotValues.get(payload.slot);
    if (existing && existing.name === entry.name && existing.contentId === entry.contentId) return true;
    this.slotValues.set(payload.slot, { name: entry.name, contentId: entry.contentId });
    return true;
  }
}
