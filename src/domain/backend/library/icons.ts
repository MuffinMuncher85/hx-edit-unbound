// Pure parts of capture_icons.py: keyword rules pick a capture's gear picture, with a stable
// name hash fallback. Loading icons.json and checking uploaded files stay with the host.

import { isRecord, type UnknownRecord } from "../catalog/catalogRecord";
import { UPLOADED_PATTERN } from "./constants";
import type { CatalogEntry } from "./types";

const GEAR_GROUPS: Readonly<Record<string, string>> = {
  amp: "amp",
  preamp: "amp",
  "amp-cab": "rig",
  "amp-pedal-cab": "rig",
  pedal: "pedal",
  "pedal-amp": "pedal",
  cab: "other",
  studio: "other",
  outboard: "other",
  experimental: "other",
  space: "other",
};

const ALLOWED: Readonly<Record<string, ReadonlySet<string>>> = {
  pedal: new Set(["pedal"]),
  amp: new Set(["amp", "rig", "cab", "other"]),
  rig: new Set(["amp", "rig", "cab", "other"]),
  other: new Set(["amp", "rig", "cab", "pedal", "other"]),
};

const CAB_CUE = /(?<![a-z0-9])(\dx\d\d?|cab|cabinet|ir|irs|impulse|speaker)(?![a-z])/;
const PICKER_GROUPS: ReadonlyArray<readonly [string, string]> = [
  ["amp", "Amps"],
  ["rig", "Amp + cab"],
  ["cab", "Cabs"],
  ["pedal", "Pedals"],
  ["other", "Other gear"],
];

export interface IconRule {
  readonly id: string;
  readonly group: string;
  readonly keyword: string;
  readonly pattern: RegExp;
  readonly score: number;
}

export interface IconRules {
  readonly rules: readonly IconRule[];
  readonly generic: Readonly<Record<string, readonly string[]>>;
  readonly iconIds: readonly string[];
  readonly iconGroups: ReadonlyArray<{ id: string; group: string }>;
}

/** Implements the `words` helper in the icons module. */
function words(text: string, camel = true): string {
  const split = camel ? text.replace(/(?<=[a-z])(?=[A-Z])/g, " ") : text;
  return ` ${split.toLowerCase().replace(/[^a-z0-9.+]+/g, " ")} `;
}

/** Implements the `escapeRegExp` helper in the icons module. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Implements the `keywordPattern` helper in the icons module. */
function keywordPattern(keyword: string): RegExp {
  const text = escapeRegExp(words(keyword).trim());
  const tail = /\d$/.test(keyword) ? "(?![0-9])" : "(?![a-z])";
  return new RegExp(`(?<![a-z0-9])${text}${tail}`);
}

/** Implements the `compileIconRules` helper in the icons module. */
function compileIconRules(icon: UnknownRecord, weak: ReadonlySet<string>): IconRule[] {
  const id = icon["id"];
  const group = icon["group"];
  if (typeof id !== "string" || typeof group !== "string" || !Array.isArray(icon["keywords"])) return [];
  const rules: IconRule[] = [];
  for (const keyword of icon["keywords"]) {
    if (typeof keyword !== "string") continue;
    rules.push({
      id,
      group,
      keyword,
      pattern: keywordPattern(keyword),
      score: weak.has(keyword) ? 1 : keyword.length,
    });
  }
  return rules;
}

/** capture_icons.rules: compile icons.json's keyword list. */
export function parseIconRules(data: unknown): IconRules {
  if (!isRecord(data) || !Array.isArray(data["icons"])) throw new Error("Invalid NAM capture icon rules");
  const weak = new Set<string>(
    Array.isArray(data["weak"]) ? data["weak"].filter((item): item is string => typeof item === "string") : [],
  );
  const rules: IconRule[] = [];
  const iconIds: string[] = [];
  const iconGroups: Array<{ id: string; group: string }> = [];
  for (const icon of data["icons"]) {
    if (!isRecord(icon) || typeof icon["id"] !== "string" || typeof icon["group"] !== "string") continue;
    const id = icon["id"];
    const group = icon["group"];
    iconIds.push(id);
    iconGroups.push({ id, group });
    rules.push(...compileIconRules(icon, weak));
  }
  const generic: Record<string, readonly string[]> = {};
  const sourceGeneric = data["generic"];
  for (const [group, pool] of Object.entries(isRecord(sourceGeneric) ? sourceGeneric : {})) {
    if (Array.isArray(pool)) generic[group] = pool.filter((item): item is string => typeof item === "string");
  }
  return { rules, generic, iconIds, iconGroups };
}

/** Implements the `rotl` helper in the icons module. */
function rotl(value: number, bits: number): number {
  return ((value << bits) | (value >>> (32 - bits))) >>> 0;
}

/** Implements the `choose` operation. */
function choose(b: number, c: number, d: number): number {
  return (b & c) | (~b & d);
}
/** Implements the `parity` helper in the icons module. */
function parity(b: number, c: number, d: number): number {
  return b ^ c ^ d;
}
/** Implements the `majority` helper in the icons module. */
function majority(b: number, c: number, d: number): number {
  return (b & c) | (b & d) | (c & d);
}
const SHA1_ROUNDS = [choose, parity, majority, parity] as const;
const SHA1_CONSTANTS = [0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xca62c1d6] as const;

/** Implements the `sha1Hex` helper in the icons module. */
function sha1Hex(text: string): string {
  const input = new TextEncoder().encode(text);
  const bitLength = input.length * 8;
  const size = Math.ceil((input.length + 9) / 64) * 64;
  const bytes = new Uint8Array(size);
  bytes.set(input);
  bytes[input.length] = 0x80;
  const view = new DataView(bytes.buffer);
  view.setUint32(size - 8, Math.floor(bitLength / 0x100000000), false);
  view.setUint32(size - 4, bitLength >>> 0, false);
  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const words = new Uint32Array(80);
  for (let offset = 0; offset < size; offset += 64) {
    for (let index = 0; index < 16; index += 1) words[index] = view.getUint32(offset + index * 4, false);
    for (let index = 16; index < 80; index += 1) {
      const value =
        (words[index - 3] ?? 0) ^ (words[index - 8] ?? 0) ^ (words[index - 14] ?? 0) ^ (words[index - 16] ?? 0);
      words[index] = rotl(value, 1);
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let index = 0; index < 80; index += 1) {
      const round = Math.floor(index / 20);
      const f = (SHA1_ROUNDS[round] ?? parity)(b, c, d);
      const k = SHA1_CONSTANTS[round] ?? 0;
      const temp = (rotl(a, 5) + f + e + k + (words[index] ?? 0)) >>> 0;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = temp;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }
  return [h0, h1, h2, h3, h4].map((value) => value.toString(16).padStart(8, "0")).join("");
}

/** capture_icons.pick: the best keyword match, else a stable generic picture from the name hash. */
export function pickIcon(name: unknown, gear: unknown, rules: IconRules): string {
  const text = name === undefined || name === null ? "" : String(name);
  const gearName = typeof gear === "string" ? gear : "";
  const group = GEAR_GROUPS[gearName] ?? null;
  const texts = [words(text), words(text, false)];
  const cab = texts.some((item) => CAB_CUE.test(item));
  const allowed = ALLOWED[group ?? "other"] ?? ALLOWED["other"];
  let best: { id: string; score: number } | null = null;
  for (const rule of rules.rules) {
    if (!allowed?.has(rule.group) || !texts.some((item) => rule.pattern.test(item))) continue;
    let score = rule.score;
    if (rule.group === "cab") score += cab && (group === null || group === "other") ? 10 : -3;
    if (best === null || score > best.score) best = { id: rule.id, score };
  }
  if (best) return best.id;
  const pool = rules.generic[group ?? "other"] ?? [];
  if (pool.length === 0) throw new Error(`No generic icon for ${group ?? "other"}`);
  const index = Number(BigInt(`0x${sha1Hex(text)}`) % BigInt(pool.length));
  return pool[index] ?? "";
}

/** capture_icons.icon_for: the user's known/uploaded choice, else the name-picked picture. */
export function iconFor(
  entry: CatalogEntry,
  rules: IconRules,
  uploaded: (id: string) => boolean = () => false,
): string {
  const chosen = entry["icon"];
  if (typeof chosen === "string" && rules.iconIds.includes(chosen)) return chosen;
  if (typeof chosen === "string" && UPLOADED_PATTERN.test(chosen) && uploaded(chosen)) return chosen;
  return pickIcon(entry["name"], entry["gear"], rules);
}

/** capture_icons.picker_groups: the library window's picture groups in icons.json order. */
export function pickerGroups(rules: IconRules): Array<{ label: string; ids: string[] }> {
  return PICKER_GROUPS.map(([group, label]) => ({
    label,
    ids: rules.iconGroups.filter((icon) => icon.group === group).map((icon) => icon.id),
  }));
}
