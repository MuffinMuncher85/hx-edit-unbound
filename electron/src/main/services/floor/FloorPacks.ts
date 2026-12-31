// Real-gear and full-size capture Art packs: streamed GitHub downloads, SHA-256/size checks, yauzl
// extraction into a staging folder, and an atomic replacement that keeps the previous pack on failure.

import { createHash } from "node:crypto";
import { createWriteStream, mkdirSync } from "node:fs";
import { once } from "node:events";
import { dirname, join } from "node:path";

import type { FloorPackDownload } from "../../../domain/backend/live/floor/types";
import { extractArtPack, installArtPack, removePath } from "./FloorPackArchive";

export type ArtVariant = "named" | "plain" | "captures";

export interface ArtAsset {
  name: string;
  sha: string;
  size: number;
  repo?: string;
  tag?: string;
  inside: string[];
}

export interface FloorPackDownloadOptions {
  dataFolder: string;
  captureIcons?: () => readonly string[];
  fetchImpl?: typeof fetch;
  assets?: Partial<Record<ArtVariant, ArtAsset>>;
  onUpdate?: (state: FloorPackDownload) => void;
}

const DEFAULT_ASSETS: Record<ArtVariant, ArtAsset> = {
  named: {
    name: "real-gear-named.zip",
    sha: "7634415b68a5a447598ce5f87ce1d875058bba7e5dad5b30f7b8d20b0808227c",
    size: 246505714,
    repo: "Suddl3/hx-unbound-art",
    tag: "real-gear-2026-12-02",
    inside: ["named"],
  },
  plain: {
    name: "real-gear-plain.zip",
    sha: "45cca878aaa041b8617694fc83276b475d1a77e430e369f2fa7e6c5655ed2103",
    size: 246317851,
    repo: "Suddl3/hx-unbound-art",
    tag: "real-gear-2026-12-02",
    inside: ["plain"],
  },
  captures: {
    name: "nam-gear-art.zip",
    sha: "ff98e347b425d9f2791d4523fbcd7e7815e251827c53a4dedefe2209e888ae85",
    size: 35797418,
    repo: "Suddl3/hx-edit-unbound",
    tag: "gear-art-2026-11-22",
    inside: ["nam-gear-art", "full"],
  },
};

/** Implements the `stateError` helper in the floor packs module. */
function stateError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Implements the `percent` helper in the floor packs module. */
function percent(done: number, total: number): number {
  return total > 0 ? Math.max(0, Math.min(100, Math.round((done / total) * 100))) : 0;
}

export class FloorPackDownloads {
  private readonly options: FloorPackDownloadOptions;
  private readonly assets: Record<ArtVariant, ArtAsset>;
  private current: FloorPackDownload | null = null;
  private controller: AbortController | null = null;
  private stopped = false;
  private task: Promise<void> | null = null;

  /** Initializes the FloorPackDownloads instance and its dependencies. */
  constructor(options: FloorPackDownloadOptions) {
    this.options = options;
    this.assets = { ...DEFAULT_ASSETS, ...options.assets };
  }

  /** Implements the `state` helper in the floor packs module. */
  state(): FloorPackDownload | null {
    return this.current ? { ...this.current } : null;
  }

  /** Implements the `start` operation. */
  start(variant: ArtVariant): boolean {
    if (!(variant in this.assets) || (this.current && this.current.running)) return false;
    const asset = this.assets[variant];
    this.stopped = false;
    this.controller = new AbortController();
    this.current = { variant, phase: "download", done: 0, total: asset.size, running: true };
    this.update();
    this.task = this.run(variant, asset).finally(() => {
      this.task = null;
      this.controller = null;
    });
    return true;
  }

  /** Implements the `cancel` operation. */
  cancel(): boolean {
    if (!this.current || !this.current.running) return false;
    this.stopped = true;
    this.current.stop = true;
    this.controller?.abort();
    return true;
  }

  /** Implements the `wait` operation. */
  async wait(): Promise<void> {
    await this.task;
  }

  /** Implements the `update` operation. */
  private update(): void {
    if (this.current) this.options.onUpdate?.({ ...this.current });
  }

  /** Implements the `target` helper in the floor packs module. */
  private target(variant: ArtVariant): string {
    return variant === "captures"
      ? join(this.options.dataFolder, "art", "nam-gear-art", "full")
      : join(this.options.dataFolder, "art", "real-gear", variant);
  }

  /** Implements the `run` operation. */
  private async run(variant: ArtVariant, asset: ArtAsset): Promise<void> {
    const target = this.target(variant);
    const part = `${target}.zip.part`;
    const staging = `${target}.new`;
    try {
      mkdirSync(dirname(target), { recursive: true });
      await this.download(part, asset);
      this.current = { ...this.current!, phase: "unzipping" };
      this.update();
      const count = await extractArtPack(
        part,
        staging,
        asset.inside,
        variant,
        this.options.captureIcons,
        () => this.stopped,
      );
      installArtPack(staging, target);
      this.current = {
        ...this.current!,
        phase: "done",
        running: false,
        done: asset.size,
        total: asset.size,
        count,
        folder: target,
      };
    } catch (error) {
      this.fail(error, staging);
    } finally {
      removePath(part);
      this.update();
    }
  }

  /** Implements the `download` helper in the floor packs module. */
  private async download(part: string, asset: ArtAsset): Promise<void> {
    const response = await this.open(asset);
    if (!response.body) throw new Error("The download had no body.");
    const total = Number(response.headers.get("content-length")) || asset.size;
    this.current = { ...this.current!, total };
    this.update();
    const hash = createHash("sha256");
    const writer = createWriteStream(part);
    try {
      await this.writeBody(response.body, writer, hash);
      writer.end();
      await once(writer, "finish");
    } catch (error) {
      writer.destroy();
      throw error;
    }
    if (this.current?.done !== asset.size)
      throw new Error("The download was incomplete. Check your connection and try again.");
    if (hash.digest("hex") !== asset.sha) {
      throw new Error("The download came out wrong (its checksum differs). Try again.");
    }
  }

  /** Implements the `open` operation. */
  private async open(asset: ArtAsset): Promise<Response> {
    const repo = asset.repo ?? "Suddl3/hx-unbound-art";
    const tag = asset.tag ?? "real-gear-2026-12-02";
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const response = await fetchImpl(`https://github.com/${repo}/releases/download/${tag}/${asset.name}`, {
      ...(this.controller ? { signal: this.controller.signal } : {}),
      headers: { "User-Agent": "hx-edit-unbound" },
    }).catch((error) => {
      throw new Error(`No connection to GitHub (${stateError(error)}).`);
    });
    if (!response.ok) throw new Error(`The download was refused (${response.status}). Try again later.`);
    return response;
  }

  /** Writes the body. */
  private async writeBody(
    body: AsyncIterable<Uint8Array>,
    writer: ReturnType<typeof createWriteStream>,
    hash: ReturnType<typeof createHash>,
  ): Promise<void> {
    let done = 0;
    const total = this.current?.total ?? 0;
    for await (const chunk of body) {
      if (this.stopped) throw new Error("Download stopped.");
      const bytes = Buffer.from(chunk as Uint8Array);
      hash.update(bytes);
      done += bytes.length;
      if (!writer.write(bytes)) await once(writer, "drain");
      this.current = { ...this.current!, done };
      if (percent(done, total) !== percent(done - bytes.length, total)) this.update();
    }
  }

  /** Implements the `fail` helper in the floor packs module. */
  private fail(error: unknown, staging: string): void {
    removePath(staging);
    if (this.stopped || (error as Error).name === "AbortError") {
      this.current = { ...this.current!, running: false, cancelled: true, stop: false };
      return;
    }
    this.current = { ...this.current!, running: false, error: stateError(error) };
  }
}
