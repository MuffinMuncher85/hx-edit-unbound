// Local Level guitar recordings and the active selection. The store lives in the application data
// folder, never the repository, and the sameness of its source rules lets A/B Hear reuse it.

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import type { LevelGuitar, LevelGuitarStoreData } from "../../domain/backend/live/levels/types";
import { writeJsonAtomic } from "./AtomicFile";
import { dataFolder } from "./paths";

const STORE_FILE = "level-guitars.json";
const LEGACY_FILE = "level-guitar.json";
const LEGACY_TAKE = "level-take.wav";
const TAKES_FOLDER = "level-guitars";

export interface LevelGuitarStoreOptions {
  folder?: string;
  platform?: NodeJS.Platform;
  homeDir?: string;
  env?: Record<string, string | undefined>;
  now?: () => Date;
}

interface LegacyPayload {
  peak?: unknown;
  when?: unknown;
  take?: unknown;
}

/** Checks whether the value is a record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Implements the `inside` helper in the level guitar store module. */
function inside(folder: string, file: string): boolean {
  const relative = path.relative(path.resolve(folder), path.resolve(file));
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

/** Reads the JSON. */
function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export class LevelGuitarStore {
  readonly folder: string;
  readonly takesFolder: string;
  private readonly now: () => Date;

  /** Initializes the LevelGuitarStore instance and its dependencies. */
  constructor(options: LevelGuitarStoreOptions = {}) {
    const home = options.homeDir ?? options.env?.HOME ?? options.env?.USERPROFILE ?? homedir();
    this.folder =
      options.folder ??
      dataFolder({
        platform: options.platform ?? process.platform,
        home,
        ...(options.env ? { env: options.env as NodeJS.ProcessEnv } : {}),
      });
    this.takesFolder = path.join(this.folder, TAKES_FOLDER);
    this.now = options.now ?? (() => new Date());
  }

  /** Read the store, migrate the old single-take files in memory and discard unusable entries. */
  load(): LevelGuitarStoreData {
    const raw = readJson(path.join(this.folder, STORE_FILE));
    const migrated = isRecord(raw) && Array.isArray(raw["guitars"]) ? this.validated(raw["guitars"]) : this.legacy();
    const wanted = isRecord(raw) && typeof raw["last"] === "string" ? raw["last"] : null;
    const last = migrated.some((guitar) => guitar.id === wanted) ? wanted : (migrated.at(-1)?.id ?? null);
    return { guitars: migrated, last };
  }

  /** Implements the `save` operation. */
  async save(data: LevelGuitarStoreData): Promise<void> {
    const guitars = data.guitars.map((guitar) => ({
      id: guitar.id,
      name: guitar.name,
      peak: guitar.peak,
      when: guitar.when,
      file: guitar.file,
    }));
    await writeJsonAtomic(path.join(this.folder, STORE_FILE), { guitars, last: data.last }, { indent: 2 });
  }

  /** Implements the `nameFor` helper in the level guitar store module. */
  nameFor(typed: unknown, data: LevelGuitarStoreData): string {
    const clean = String(typed ?? "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 40);
    if (clean) return clean;
    const names = new Set(data.guitars.map((guitar) => guitar.name.toLowerCase()));
    if (!names.has("my guitar")) return "My guitar";
    let number = 2;
    while (names.has(`guitar ${number}`)) number += 1;
    return `Guitar ${number}`;
  }

  /** Returns the take path. */
  takePath(id: string): string {
    mkdirSync(this.takesFolder, { recursive: true });
    return path.join(this.takesFolder, `${id}-${randomUUID().slice(0, 6)}.wav`);
  }

  /** Implements the `newId` helper in the level guitar store module. */
  newId(): string {
    return `g${randomUUID().replace(/-/g, "").slice(0, 10)}`;
  }

  /** Deletes the take. */
  deleteTake(file: string): void {
    if (!inside(this.folder, file)) return;
    try {
      rmSync(file, { force: true });
    } catch {
      // A locked recording is left for the next attempt; its store entry is still removed.
    }
  }

  /** Returns the now text. */
  nowText(): string {
    return this.now().toISOString();
  }

  /** Implements the `validated` helper in the level guitar store module. */
  private validated(raw: unknown[]): LevelGuitar[] {
    const found: LevelGuitar[] = [];
    for (const item of raw) {
      if (!isRecord(item)) continue;
      const id = item["id"];
      const name = item["name"];
      const peak = item["peak"];
      const when = item["when"];
      const file = item["file"];
      if (
        typeof id !== "string" ||
        !id ||
        typeof name !== "string" ||
        name.length === 0 ||
        name.length > 40 ||
        typeof peak !== "number" ||
        !Number.isFinite(peak) ||
        typeof when !== "string" ||
        typeof file !== "string" ||
        !path.isAbsolute(file) ||
        !inside(this.folder, file)
      ) {
        continue;
      }
      found.push({ id, name, peak, when, file });
    }
    return found;
  }

  /** Implements the `legacy` helper in the level guitar store module. */
  private legacy(): LevelGuitar[] {
    const old = readJson(path.join(this.folder, LEGACY_FILE)) as LegacyPayload | null;
    const take = path.join(this.folder, LEGACY_TAKE);
    if (!old || typeof old.peak !== "number" || !Number.isFinite(old.peak) || !existsSync(take)) return [];
    return [
      {
        id: "g1",
        name: "My guitar",
        peak: old.peak,
        when: typeof old.when === "string" ? old.when : this.nowText(),
        file: take,
      },
    ];
  }
}
