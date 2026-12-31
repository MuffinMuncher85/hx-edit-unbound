// Decode the Floor's Unbound settings table (the identify reply's `set` bytes, format 1). The table is the
// firmware's own description of each setting's name, choices or range, default and pack-word field.

import type { SettingsReading, SettingsRow } from "../../../shared/types/floorSettings";
import { groupSettings } from "./settingsReading";

const FORMAT = 1;
const HEAD = 16;
const ENTRY = 16;
const PER_PAGE = 6;
const NO_STRINGS = 0xffff;
const EMPTY_SLOT = 0x17e;
const NUMBER = 0x01;
const SHOWN = 0x80;
const MAX_CHOICES = 64;
const DATA_BITS = 27;
const MAGIC = 0xa;
const EMPTY_WORD = MAGIC << DATA_BITS;
const WORDS = new Set([58, 59, 62, 63, 120, 121, 123, 124, 125, 130, 131, 132]);
const PER_PRESET = 0xed;
const METRONOME_BEATS = 0xd6;
const METRONOME_ACCENT = 0xd7;
const decoder = new TextDecoder();

export interface UnboundSetting {
  vid: number;
  word: number;
  lsb: number;
  width: number;
  number: boolean;
  shown: boolean;
  minimum: number;
  maximum: number;
  default: number;
  name: string;
  choices: readonly string[];
}

interface UnboundPage {
  title: string;
  vids: readonly number[];
}

export interface UnboundSettingsTable {
  settings: ReadonlyMap<number, UnboundSetting>;
  pages: readonly UnboundPage[];
}

export type SettingsTableRead =
  | { state: "valid"; format: number; table: UnboundSettingsTable }
  | { state: "absent" }
  | { state: "newer" | "invalid"; format?: number };

/** Reads a small unsigned field from the table without confusing signed JS bit operations. */
function u16(view: DataView, at: number): number {
  return view.getUint16(at, true);
}

/** Reads a three-line label as the Floor displays it: non-printing characters become spaces. */
function clean(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Reads one NUL-terminated UTF-8 string inside the given bounds, or null when it is cut off. */
function cString(blob: Uint8Array, start: number, end: number): string | null {
  if (start < 0 || start >= end || end > blob.length) return null;
  const stop = blob.indexOf(0, start);
  if (stop < 0 || stop >= end) return null;
  return clean(decoder.decode(blob.subarray(start, stop)));
}

/** Reads the setting labels in their given order. */
function labels(blob: Uint8Array, start: number, end: number, count: number): string[] | null {
  const out: string[] = [];
  let at = start;
  for (let index = 0; index < count; index += 1) {
    const stop = blob.indexOf(0, at);
    if (stop < 0 || stop >= end) return null;
    out.push(clean(decoder.decode(blob.subarray(at, stop))));
    at = stop + 1;
  }
  return out;
}

/** Validates one entry's field geometry and range before it can become a setting. */
function validField(setting: UnboundSetting): boolean {
  if (!WORDS.has(setting.word) || setting.width < 1 || setting.lsb + setting.width > DATA_BITS) return false;
  if (setting.vid === EMPTY_SLOT || setting.minimum > setting.default || setting.default > setting.maximum)
    return false;
  return setting.maximum - setting.minimum < 1 << setting.width;
}

/** Reads one table entry, returning undefined for an entry the build does not have. */
function readEntry(
  blob: Uint8Array,
  view: DataView,
  index: number,
  strings: number,
  pagesAt: number,
): UnboundSetting | null | undefined {
  const at = HEAD + ENTRY * index;
  const vid = u16(view, at);
  const [word = 0, lsb = 0, width = 0, flags = 0] = blob.subarray(at + 2, at + 6);
  const offset = u16(view, at + 6);
  if (offset === NO_STRINGS) return undefined;
  const minimum = u16(view, at + 8);
  const maximum = u16(view, at + 10);
  const number = (flags & NUMBER) !== 0;
  const choices = number ? 0 : maximum - minimum + 1;
  if (choices > MAX_CHOICES || strings + offset >= pagesAt) return null;
  const words = labels(blob, strings + offset, pagesAt, 1 + choices);
  if (words === null) return null;
  const setting: UnboundSetting = {
    vid,
    word,
    lsb,
    width,
    number,
    shown: (flags & SHOWN) !== 0,
    minimum,
    maximum,
    default: u16(view, at + 12),
    name: words[0] ?? "",
    choices: number ? [] : words.slice(1),
  };
  return validField(setting) ? setting : null;
}

/** Reads one settings entry list; null means the table does not hold together. */
function readEntries(blob: Uint8Array, view: DataView): Map<number, UnboundSetting> | null {
  const count = blob[1]!;
  const strings = u16(view, 12);
  const pagesAt = u16(view, 14);
  if (HEAD + ENTRY * count > strings || strings > pagesAt || pagesAt > blob.length) return null;
  const settings = new Map<number, UnboundSetting>();
  for (let index = 0; index < count; index += 1) {
    const entry = readEntry(blob, view, index, strings, pagesAt);
    if (entry === null) return null;
    if (entry === undefined) continue;
    if (settings.has(entry.vid)) return null;
    settings.set(entry.vid, entry);
  }
  return settings;
}

/** Reads one page's ordered setting ids and its title datum. */
function readPage(
  blob: Uint8Array,
  view: DataView,
  index: number,
  settings: ReadonlyMap<number, UnboundSetting>,
  pagesAt: number,
  titlesAt: number,
  address: number,
): UnboundPage | null {
  const at = pagesAt + 12 * index;
  const vids: number[] = [];
  for (let slot = 0; slot < PER_PAGE; slot += 1) {
    const vid = u16(view, at + 2 * slot);
    if (settings.has(vid) && !vids.includes(vid)) vids.push(vid);
  }
  const titleAt = (view.getUint32(titlesAt + 4 * index, true) - address) >>> 0;
  const title = cString(blob, titleAt, blob.length);
  return title === null ? null : { title, vids };
}

/** Parses the settings table bytes, rejecting any cut-off or contradictory page. */
function parseTable(blob: Uint8Array): UnboundSettingsTable | null {
  if (blob.length < HEAD) return null;
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const pageCount = blob[3]!;
  const address = view.getUint32(8, true);
  const pagesAt = u16(view, 14);
  const titlesAt = pagesAt + 12 * pageCount;
  if (titlesAt + 4 * pageCount > blob.length) return null;
  const settings = readEntries(blob, view);
  if (settings === null) return null;
  const pages: UnboundPage[] = [];
  for (let index = 0; index < pageCount; index += 1) {
    const page = readPage(blob, view, index, settings, pagesAt, titlesAt, address);
    if (page === null) return null;
    pages.push(page);
  }
  return { settings, pages };
}

/** Classifies absent, too-newer, malformed and valid settings tables without guessing support. */
export function readSettingsTable(value: unknown): SettingsTableRead {
  if (value === undefined) return { state: "absent" };
  if (!(value instanceof Uint8Array) || value.length === 0) return { state: "invalid" };
  if (value[0]! > FORMAT) return { state: "newer", format: value[0]! };
  if (value[0]! !== FORMAT) return { state: "invalid", format: value[0]! };
  const table = parseTable(value);
  return table === null ? { state: "invalid", format: FORMAT } : { state: "valid", format: FORMAT, table };
}

/** Adds the shown settings of one page without losing the first page's order. */
function addPageSettings(
  table: UnboundSettingsTable,
  page: UnboundPage,
  shown: UnboundSetting[],
  seen: Set<number>,
): void {
  for (const vid of page.vids) {
    const setting = table.settings.get(vid);
    if (!setting?.shown || seen.has(vid)) continue;
    shown.push(setting);
    seen.add(vid);
  }
}

/** Lists the settings this build shows, using its Unbound page order first. */
export function shownSettings(table: UnboundSettingsTable): UnboundSetting[] {
  const shown: UnboundSetting[] = [];
  const seen = new Set<number>();
  for (const page of table.pages) addPageSettings(table, page, shown, seen);
  for (const setting of table.settings.values()) {
    if (setting.shown && !seen.has(setting.vid)) shown.push(setting);
  }
  return shown;
}

/** Whether this table exposes the preset-owned metronome its feature requires. */
export function supportsPresetMetronome(table: UnboundSettingsTable): boolean {
  return (
    table.settings.get(PER_PRESET)?.shown === true &&
    table.settings.has(METRONOME_BEATS) &&
    table.settings.has(METRONOME_ACCENT)
  );
}

/** Reads the stored number from a valid magic-bearing pack word, or the default for a bad field. */
export function settingValue(setting: UnboundSetting, word: unknown): number {
  if (typeof word !== "number" || !Number.isInteger(word) || (word >>> 0) >> DATA_BITS !== MAGIC)
    return setting.default;
  const mask = (1 << setting.width) - 1;
  const found = setting.minimum + ((((word >>> 0) >>> setting.lsb) & mask) ^ (setting.default - setting.minimum));
  return found <= setting.maximum ? found : setting.default;
}

/** Changes one field of a pack word while preserving every other field and setting its magic when missing. */
export function withSettingValue(setting: UnboundSetting, word: unknown, value: number): number | null {
  if (!Number.isInteger(value) || value < setting.minimum || value > setting.maximum) return null;
  const valid = typeof word === "number" && Number.isInteger(word) && (word >>> 0) >> DATA_BITS === MAGIC;
  const base = valid ? (word as number) >>> 0 : EMPTY_WORD;
  const mask = (1 << setting.width) - 1;
  const field = (value - setting.minimum) ^ (setting.default - setting.minimum);
  return ((base & ~(mask << setting.lsb)) | (field << setting.lsb)) >>> 0;
}

/** Builds the displayed text for one numeric or choice setting value. */
function display(setting: UnboundSetting, value: number): string {
  return setting.number ? String(value) : (setting.choices[value - setting.minimum] ?? String(value));
}

/** Records the first page that owns each shown setting, before page labels lose their prefix. */
function notePageOwner(found: Map<number, string>, table: UnboundSettingsTable, page: UnboundPage, vid: number): void {
  if (table.settings.get(vid)?.shown && !found.has(vid)) found.set(vid, page.title.replace(/^Unbound:\s*/, ""));
}

/** Records the first page that owns each shown setting, before page labels lose their prefix. */
function pageBySetting(table: UnboundSettingsTable): Map<number, string> {
  const found = new Map<number, string>();
  for (const page of table.pages) for (const vid of page.vids) notePageOwner(found, table, page, vid);
  return found;
}

/** Builds one displayed row from a setting and its pack-word value. */
function settingRow(setting: UnboundSetting, index: number, page: string, word: unknown): SettingsRow {
  const rawValue = settingValue(setting, word);
  const choices = setting.number ? undefined : setting.choices.map((_, choice) => setting.minimum + choice);
  return {
    identifier: `0x${setting.vid.toString(16).toUpperCase().padStart(2, "0")}`,
    group: "Unbound",
    page,
    order: index + 1,
    label: setting.name,
    rawValue,
    displayValue: display(setting, rawValue),
    defaultValue: setting.default,
    changed: rawValue !== setting.default,
    permission: setting.number ? "writable-number" : "writable-choice",
    ...(setting.number ? { range: { min: setting.minimum, max: setting.maximum } } : {}),
    ...(choices ? { choices, choiceLabels: setting.choices } : {}),
  };
}

/** Builds a settings reading from firmware-described settings and their pack-word values. */
export function settingsReadingFromTable(
  connectionId: string,
  readAt: string,
  table: UnboundSettingsTable,
  words: ReadonlyMap<number, unknown>,
): SettingsReading {
  const pages = pageBySetting(table);
  const rows = shownSettings(table).map((setting, index) =>
    settingRow(setting, index, pages.get(setting.vid) ?? "Other", words.get(setting.word)),
  );
  return { connectionId, readAt, groups: groupSettings(rows), status: "current" };
}
