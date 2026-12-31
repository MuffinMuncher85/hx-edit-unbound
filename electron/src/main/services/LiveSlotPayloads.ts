// Finding the WAV payload for a library capture or version and remembering the content ids the slots match.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

import { inspectPayload } from "../../domain/backend/live/floorInventory";
import { SlotError } from "../../domain/backend/live/liveSlots";
import { samplesFromWav } from "../../domain/backend/ir";
import {
  VERSIONS,
  asciiName,
  isCaptureIdentity,
  isVersionKey,
  keepEnd,
  setVersionPayload,
  slotNames,
  type CatalogEntry,
} from "../../domain/backend/library";
import { isRecord } from "../../domain/backend/catalog/catalogRecord";
import type { NamConverterPort } from "../../domain/backend/session/types";
import type { LibraryRepository } from "./LibraryRepository";
import type { SlotPayload } from "./LiveSlotDevice";

export interface LiveSlotPayloadsOptions {
  repository: LibraryRepository;
  converter?: NamConverterPort;
  cacheFolder?: string;
  trace?: (message: string) => void;
}

/** Returns the error text. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class LiveSlotPayloads {
  readonly cacheFolder: string;
  private readonly repository: LibraryRepository;
  private readonly converter?: NamConverterPort;
  private readonly trace?: (message: string) => void;

  /** Initializes the LiveSlotPayloads instance and its dependencies. */
  constructor(options: LiveSlotPayloadsOptions) {
    this.repository = options.repository;
    this.converter = options.converter;
    this.trace = options.trace;
    this.cacheFolder = options.cacheFolder ?? join(dirname(options.repository.folder), "workbench", "payloads");
  }

  /** Implements the `quickIndex` helper in the live slot payloads module. */
  quickIndex(): void {
    let entries: Record<string, CatalogEntry>;
    try {
      entries = this.repository.entries();
    } catch {
      return;
    }
    for (const [identity, entry] of Object.entries(entries)) {
      try {
        this.indexEntry(identity, entry);
      } catch {
        // A capture without a usable payload stays in the library without slot matching.
      }
    }
  }

  /** Implements the `indexEntry` helper in the live slot payloads module. */
  private indexEntry(identity: string, entry: CatalogEntry): void {
    if (entry.format === ".wav") {
      const source = this.repository.sourcePath(identity, entry);
      if (!existsSync(source.path)) return;
      this.repository.registerPayloadId(identity, inspectPayload(readFileSync(source.path)).contentId);
      return;
    }
    const cached = join(this.cacheFolder, `${identity}.wav`);
    if (!existsSync(cached)) return;
    this.repository.registerPayloadId(identity, inspectPayload(readFileSync(cached)).contentId);
  }

  /** Implements the `nameFor` helper in the live slot payloads module. */
  nameFor(identity: string, key?: string): string {
    const entries = this.repository.entries();
    const entry = entries[identity];
    if (!entry) throw new SlotError("That capture is not in the NAM library.");
    const names = slotNames(entries);
    if (key !== undefined && key !== "" && key !== "original") {
      return names[identity] ?? String(entry.name || "Capture");
    }
    return names[identity] || (typeof entry.irName === "string" ? entry.irName : "") || String(entry.name || "Capture");
  }

  /** Implements the `payloadFor` helper in the live slot payloads module. */
  async payloadFor(identity: string, key?: string): Promise<SlotPayload> {
    const chosen = key === undefined || key === "" ? "original" : key;
    if (chosen !== "original" && !isVersionKey(chosen)) throw new SlotError("Unknown capture version.");
    const entry = this.repository.entries()[identity];
    if (!entry) throw new SlotError("That capture is not in the NAM library.");
    if (chosen === "original") return this.originalPayload(identity, entry);
    return this.versionPayload(identity, entry, chosen);
  }

  /** Implements the `originalPayload` helper in the live slot payloads module. */
  private async originalPayload(identity: string, entry: CatalogEntry): Promise<SlotPayload> {
    const cache = join(this.cacheFolder, `${identity}.wav`);
    const wav = existsSync(cache) ? readFileSync(cache) : await this.sourceWav(identity, entry, cache);
    const found = inspectPayload(wav);
    this.repository.registerPayloadId(identity, found.contentId);
    return { name: this.nameFor(identity), samples: samplesFromWav(wav), contentId: found.contentId };
  }

  /** Implements the `sourceWav` helper in the live slot payloads module. */
  private async sourceWav(identity: string, entry: CatalogEntry, cache: string): Promise<Uint8Array> {
    const source = this.repository.sourcePath(identity, entry);
    if (!existsSync(source.path)) throw new SlotError("The capture file is missing from the NAM library.");
    if (source.extension === ".wav") return readFileSync(source.path);
    return this.convertToCache(source.path, cache);
  }

  /** Implements the `versionPayload` helper in the live slot payloads module. */
  private async versionPayload(identity: string, entry: CatalogEntry, key: string): Promise<SlotPayload> {
    const sourcePath = this.repository.versionPath(identity, key);
    if (!existsSync(sourcePath)) throw new SlotError("That version has not been made yet.");
    const extension = VERSIONS[key as keyof typeof VERSIONS].extension;
    const wav = extension === ".wav" ? readFileSync(sourcePath) : await this.versionWav(identity, key, sourcePath);
    const found = inspectPayload(wav);
    if (extension === ".nam") this.registerVersionPayload(identity, key, found.kind, found.contentId);
    const raw = this.nameFor(identity, key);
    const name = key === "pedal" ? keepEnd(asciiName(raw), 31) : raw;
    return { name, samples: samplesFromWav(wav), contentId: found.contentId };
  }

  /** Implements the `versionWav` helper in the live slot payloads module. */
  private async versionWav(identity: string, key: string, sourcePath: string): Promise<Uint8Array> {
    const cache = join(this.cacheFolder, `${identity}.${key}.wav`);
    if (existsSync(cache)) return readFileSync(cache);
    return this.convertToCache(sourcePath, cache);
  }

  /** Converts the to cache. */
  private async convertToCache(sourcePath: string, cache: string): Promise<Uint8Array> {
    if (!this.converter || !this.converter.available()) {
      throw new SlotError(
        "The NAM converter is not available in this build, so this capture cannot be converted for the Floor.",
      );
    }
    const wav = await this.converter.convert(readFileSync(sourcePath), basename(sourcePath));
    mkdirSync(this.cacheFolder, { recursive: true });
    const temporary = `${cache}.${process.pid}.tmp`;
    writeFileSync(temporary, wav);
    renameSync(temporary, cache);
    return wav;
  }

  /** Registers the version payload. */
  private registerVersionPayload(identity: string, key: string, kind: string, payload: string): void {
    try {
      if (kind !== "nam") throw new Error("Converted version is not a NAM payload");
      const entries = this.repository.readCatalog(true);
      if (!setVersionPayload(entries, identity, key, payload)) return;
      this.repository.writeCatalog(entries);
      this.repository.changed();
    } catch (error) {
      this.trace?.(`floor live: version payload register: ${errorText(error)}`);
    }
  }

  /** Implements the `versionContentId` helper in the live slot payloads module. */
  versionContentId(identity: string, key: string): string | null {
    if (!isVersionKey(key)) return null;
    if (VERSIONS[key].extension === ".wav") return this.installedVersionContent(identity, key);
    const catalog = this.repository.readCatalog();
    const entry = catalog[identity];
    if (!isRecord(entry)) return null;
    const versions = isRecord(entry.versions) ? entry.versions : {};
    const version = versions[key];
    if (!isRecord(version)) return null;
    return isCaptureIdentity(version.payload) ? version.payload : null;
  }

  /** Implements the `installedVersionContent` helper in the live slot payloads module. */
  private installedVersionContent(identity: string, key: string): string | null {
    try {
      const path = this.repository.versionPath(identity, key);
      if (!existsSync(path)) return null;
      return inspectPayload(readFileSync(path)).contentId;
    } catch {
      return null;
    }
  }

  /** Implements the `versionSlots` helper in the live slot payloads module. */
  versionSlots(identity: string, key: string, content: ReadonlyMap<number, string>): number[] {
    const wanted = this.versionContentId(identity, key);
    if (!wanted) return [];
    return [...content.entries()]
      .filter(([slot, found]) => slot < 128 && found === wanted)
      .map(([slot]) => slot)
      .sort((left, right) => left - right);
  }
}
