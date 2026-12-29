// The A/B listening source, cache key and kept render pairs (nam_ab.py / nam_level.py). The source is
// the player's last Levels recording, else NAM's v3 input file; pairs live in <workspace>/ab-renders.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, rmSync, statSync, utimesSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

import { dataFolder } from "./paths";
import { LevelGuitarStore } from "./LevelGuitarStore";
import type { LevelSource } from "../../domain/backend/live/levels/types";
import { namInput, wavHead } from "./ListenWav";

export const LISTEN_REVISION = 1;
export const NAM_START = 64;
export const NAM_SECONDS = 6;
export const DEFAULT_PEAK = -14;
export const LISTEN_SIDES = ["original", "pedal"] as const;
export const LISTEN_KEEP = 24;

const HASHED = 8 << 20;

export type ListenSource = LevelSource;

export interface ListenSourceOptions {
  env?: Record<string, string | undefined>;
  homeDir?: string;
  platform?: NodeJS.Platform;
  extra?: string[];
}

/** Checks whether the value is a record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads the JSON. */
function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

/** Implements the `listenHome` helper in the live listen source module. */
function listenHome(options: ListenSourceOptions): string {
  const env = options.env ?? process.env;
  return options.homeDir ?? env["HOME"] ?? env["USERPROFILE"] ?? homedir();
}

/** Implements the `listenDataFolder` helper in the live listen source module. */
export function listenDataFolder(options: ListenSourceOptions = {}): string {
  const env = options.env ?? process.env;
  return dataFolder({
    platform: options.platform ?? process.platform,
    home: listenHome(options),
    env: env as NodeJS.ProcessEnv,
  });
}

/** NAM's standard v3 input file on this PC, when present. Levels uses its fixed guitar excerpt. */
export function findListenNamInput(options: ListenSourceOptions = {}): string | null {
  return namInput(listenDataFolder(options), listenHome(options), options.extra ?? []);
}

/** Whether a path has a readable RIFF/WAVE header; the measurement worker performs the full decode. */
export function isReadableListenWav(file: string): boolean {
  return wavHead(file) !== null;
}

/** Picks the listen source. */
export function pickListenSource(options: ListenSourceOptions = {}): ListenSource | null {
  const folder = listenDataFolder(options);
  const store = new LevelGuitarStore({ folder }).load();
  const chosen = store.guitars.find((guitar) => guitar.id === store.last);
  if (chosen && isReadableListenWav(chosen.file)) {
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

/** Implements the `listenFingerprint` helper in the live listen source module. */
export function listenFingerprint(path: string): string {
  const absolute = resolve(path);
  const stats = statSync(absolute, { bigint: true });
  if (stats.size <= BigInt(HASHED)) {
    return createHash("sha256").update(readFileSync(absolute)).digest("hex");
  }
  return `${absolute}|${stats.size}|${stats.mtimeNs}`;
}

/** Implements the `numberToken` helper in the live listen source module. */
function numberToken(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "null";
  if (Number.isInteger(value)) return `${value}.0`;
  return String(value).replace(/e([+-])(\d)$/, "e$10$2");
}

/** Implements the `jsonString` helper in the live listen source module. */
function jsonString(value: string): string {
  return JSON.stringify(value);
}

/** Returns the listen cache key. */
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

  /** Initializes the ListenRenders instance and its dependencies. */
  constructor(folder: string, keep = LISTEN_KEEP) {
    this.folder = folder;
    this.keep = keep;
  }

  /** Implements the `path` helper in the live listen source module. */
  path(key: string, which: (typeof LISTEN_SIDES)[number]): string {
    if (!LISTEN_SIDES.includes(which)) throw new Error(`Unknown render: ${which}`);
    return join(this.folder, key, `${which}.wav`);
  }

  /** Implements the `lookup` operation. */
  lookup(key: string): Record<string, unknown> | null {
    const match = readMatch(join(this.folder, key, "match.json"));
    if (!match) return null;
    if (!LISTEN_SIDES.every((which) => existsSync(this.path(key, which)))) return null;
    touch(join(this.folder, key));
    return { ...match, key };
  }

  /** Implements the `prune` helper in the live listen source module. */
  prune(): void {
    const entries = folderEntries(this.folder);
    if (!entries) return;
    for (const old of entries.slice(this.keep)) {
      rmSync(join(this.folder, old.name), { recursive: true, force: true });
    }
  }
}

/** Reads the match. */
function readMatch(path: string): Record<string, unknown> | null {
  const value = readJson(path);
  return isRecord(value) ? value : null;
}

/** Implements the `touch` helper in the live listen source module. */
function touch(path: string): void {
  try {
    const now = new Date();
    utimesSync(path, now, now);
  } catch {
    // The folder can vanish between lookup and touch; the kept pair is still playable.
  }
}

/** Implements the `folderEntries` helper in the live listen source module. */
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
