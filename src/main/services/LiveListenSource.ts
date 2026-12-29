// The A/B listening source, cache key and kept render pairs (nam_ab.py / nam_level.py). The source is
// the player's last Levels recording, else NAM's v3 input file; pairs live in <workspace>/ab-renders.

import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

import { dataFolder } from "./paths";

export const LISTEN_REVISION = 1;
export const NAM_START = 64;
export const NAM_SECONDS = 6;
export const DEFAULT_PEAK = -14;
export const LISTEN_SIDES = ["original", "pedal"] as const;
export const LISTEN_KEEP = 24;

const NAM_NAMES = ["nam_v3_input.wav", "v3_0_0.wav", "input.wav"];
const NAM_LENGTH = { min: 189, max: 191 };
const HASHED = 8 << 20;
const RATE = 48000;

export interface ListenSource {
  kind: "guitar" | "nam";
  path: string;
  name: string;
  start: number;
  seconds: number | null;
  peak: number | null;
}

export interface ListenSourceOptions {
  env?: Record<string, string | undefined>;
  homeDir?: string;
  platform?: NodeJS.Platform;
  extra?: string[];
}

interface Guitar {
  id: string;
  name: string;
  peak: number;
  file: string;
}

interface GuitarStore {
  guitars: Guitar[];
  last: string | null;
}

interface WavHead {
  rate: number;
  frames: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

function listenHome(options: ListenSourceOptions): string {
  const env = options.env ?? process.env;
  return options.homeDir ?? env["HOME"] ?? env["USERPROFILE"] ?? homedir();
}

export function listenDataFolder(options: ListenSourceOptions = {}): string {
  const env = options.env ?? process.env;
  return dataFolder({
    platform: options.platform ?? process.platform,
    home: listenHome(options),
    env: env as NodeJS.ProcessEnv,
  });
}

function guitarOf(value: unknown): Guitar | null {
  if (!isRecord(value)) return null;
  const id = value["id"];
  const peak = value["peak"];
  const file = value["file"];
  if (!id || typeof peak !== "number" || typeof file !== "string" || !file) return null;
  if (!existsSync(file)) return null;
  const name = typeof value["name"] === "string" && value["name"] ? value["name"] : "My guitar";
  return { id: String(id), name, peak, file };
}

function legacyGuitars(folder: string): GuitarStore {
  const old = readJson(join(folder, "level-guitar.json"));
  const take = join(folder, "level-take.wav");
  if (!isRecord(old) || typeof old["peak"] !== "number" || !existsSync(take)) {
    return { guitars: [], last: null };
  }
  return {
    guitars: [{ id: "g1", name: "My guitar", peak: old["peak"], file: take }],
    last: "g1",
  };
}

function loadGuitars(folder: string): GuitarStore {
  const data = readJson(join(folder, "level-guitars.json"));
  if (!isRecord(data)) return legacyGuitars(folder);
  const rows = Array.isArray(data["guitars"]) ? data["guitars"] : [];
  const guitars = rows.map(guitarOf).filter((guitar): guitar is Guitar => guitar !== null);
  const wanted = data["last"];
  const chosen =
    wanted === null || wanted === undefined
      ? null
      : (guitars.find((guitar) => guitar.id === String(wanted))?.id ?? null);
  return { guitars, last: chosen ?? guitars.at(-1)?.id ?? null };
}

function parseWavHead(head: Buffer, size: number): WavHead | null {
  if (head.length < 12 || head.toString("ascii", 0, 4) !== "RIFF" || head.toString("ascii", 8, 12) !== "WAVE")
    return null;
  let format: { rate: number; block: number } | null = null;
  let frames: number | null = null;
  let position = 12;
  while (position + 8 <= head.length && position < size) {
    const tag = head.toString("ascii", position, position + 4);
    const declared = head.readUInt32LE(position + 4);
    const body = position + 8;
    if (tag === "fmt " && body + 16 <= head.length) {
      format = { rate: head.readUInt32LE(body + 4), block: head.readUInt16LE(body + 12) };
    }
    if (tag === "data") {
      const available = Math.max(0, size - body);
      frames = format && format.block > 0 ? Math.floor(Math.min(declared, available) / format.block) : 0;
    }
    if (tag === "data") break;
    position = body + declared + (declared & 1);
  }
  if (!format || frames === null || !format.rate) return null;
  return { rate: format.rate, frames };
}

function wavHead(path: string): WavHead | null {
  let fd: number;
  try {
    fd = openSync(path, "r");
  } catch {
    return null;
  }
  try {
    const size = fstatSync(fd).size;
    const head = Buffer.alloc(Math.min(size, 65536));
    readSync(fd, head, 0, head.length, 0);
    return parseWavHead(head, size);
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

function isNamInput(path: string): boolean {
  const head = wavHead(path);
  if (!head || head.rate !== RATE) return false;
  const seconds = head.frames / head.rate;
  return seconds >= NAM_LENGTH.min && seconds <= NAM_LENGTH.max;
}

function namInput(folder: string, home: string, extra: string[]): string | null {
  const folders = [folder, join(home, "Downloads"), join(home, "Documents")];
  const candidates = [...extra, ...folders.flatMap((folderPath) => NAM_NAMES.map((name) => join(folderPath, name)))];
  return candidates.find((candidate) => isNamInput(candidate)) ?? null;
}

export function pickListenSource(options: ListenSourceOptions = {}): ListenSource | null {
  const folder = listenDataFolder(options);
  const store = loadGuitars(folder);
  const chosen = store.guitars.find((guitar) => guitar.id === store.last);
  if (chosen) {
    return {
      kind: "guitar",
      path: chosen.file,
      name: chosen.name,
      start: 0,
      seconds: null,
      peak: null,
    };
  }
  const input = namInput(folder, listenHome(options), options.extra ?? []);
  if (!input) return null;
  return {
    kind: "nam",
    path: input,
    name: "NAM test guitar",
    start: NAM_START,
    seconds: NAM_SECONDS,
    peak: DEFAULT_PEAK,
  };
}

export function listenFingerprint(path: string): string {
  const absolute = resolve(path);
  const stats = statSync(absolute, { bigint: true });
  if (stats.size <= BigInt(HASHED)) {
    return createHash("sha256").update(readFileSync(absolute)).digest("hex");
  }
  return `${absolute}|${stats.size}|${stats.mtimeNs}`;
}

function numberToken(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "null";
  if (Number.isInteger(value)) return `${value}.0`;
  return String(value).replace(/e([+-])(\d)$/, "e$10$2");
}

function jsonString(value: string): string {
  return JSON.stringify(value);
}

export function listenCacheKey(source: ListenSource, capture: string, version: string): string {
  const parts = [
    String(LISTEN_REVISION),
    jsonString(listenFingerprint(source.path)),
    numberToken(source.start),
    numberToken(source.seconds),
    numberToken(source.peak),
    jsonString(listenFingerprint(capture)),
    jsonString(listenFingerprint(version)),
  ];
  return createHash("sha256")
    .update(`[${parts.join(", ")}]`)
    .digest("hex")
    .slice(0, 32);
}

export class ListenRenders {
  readonly folder: string;
  readonly keep: number;

  constructor(folder: string, keep = LISTEN_KEEP) {
    this.folder = folder;
    this.keep = keep;
  }

  path(key: string, which: (typeof LISTEN_SIDES)[number]): string {
    if (!LISTEN_SIDES.includes(which)) throw new Error(`Unknown render: ${which}`);
    return join(this.folder, key, `${which}.wav`);
  }

  lookup(key: string): Record<string, unknown> | null {
    const match = readMatch(join(this.folder, key, "match.json"));
    if (!match) return null;
    if (!LISTEN_SIDES.every((which) => existsSync(this.path(key, which)))) return null;
    touch(join(this.folder, key));
    return { ...match, key };
  }

  prune(): void {
    const entries = folderEntries(this.folder);
    if (!entries) return;
    for (const old of entries.slice(this.keep)) {
      rmSync(join(this.folder, old.name), { recursive: true, force: true });
    }
  }
}

function readMatch(path: string): Record<string, unknown> | null {
  const value = readJson(path);
  return isRecord(value) ? value : null;
}

function touch(path: string): void {
  try {
    const now = new Date();
    utimesSync(path, now, now);
  } catch {
    // The folder can vanish between lookup and touch; the kept pair is still playable.
  }
}

function folderEntries(folder: string): { name: string; mtime: number }[] | null {
  try {
    return readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => ({ name: entry.name, mtime: statSync(join(folder, entry.name)).mtimeMs }))
      .sort((left, right) => right.mtime - left.mtime);
  } catch {
    return null;
  }
}
