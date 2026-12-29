// The demo session's NAM converter port: run a .nam through the Python sidecar with the bundled A2 Lite converter
// and hand the resulting 48 kHz WAV back to the in-memory demo library.

import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import type { NamConverterPort } from "../../domain/backend/session/types";
import type { INamProcessor, NamConvertOutput } from "../../domain/backend/nam";

export interface NamConverterAdapterOptions {
  client: INamProcessor;
  converter: string;
  sidecar?: string;
  workspace?: string;
  exists?: (file: string) => boolean;
}

export class NamSidecarConverter implements NamConverterPort {
  private readonly client: INamProcessor;
  private readonly converter: string;
  private readonly sidecar?: string;
  private readonly workspace: string;
  private readonly exists: (file: string) => boolean;

  /** Initializes the NamSidecarConverter instance and its dependencies. */
  constructor(options: NamConverterAdapterOptions) {
    this.client = options.client;
    this.converter = options.converter;
    this.sidecar = options.sidecar;
    this.workspace = options.workspace ?? tmpdir();
    this.exists = options.exists ?? existsSync;
  }

  /** Implements the `available` helper in the NAM converter adapter module. */
  available(): boolean {
    if (!this.exists(this.converter)) return false;
    return !this.sidecar || this.exists(this.sidecar);
  }

  /** Implements the `convert` operation. */
  async convert(data: Uint8Array, filename: string): Promise<Uint8Array> {
    const folder = await mkdtemp(join(this.workspace, "hx-nam-convert-"));
    try {
      const input = join(folder, this.safeName(filename));
      await writeFile(input, data);
      const result = await this.client.convert({
        files: [input],
        workspace: folder,
        converter: this.converter,
        namOnly: true,
      });
      const output = outputPath(result);
      if (!output) throw new Error("The NAM sidecar did not produce an IR.");
      return new Uint8Array(await readFile(output));
    } finally {
      await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /** Returns the safe name. */
  private safeName(filename: string): string {
    const name = basename(filename || "capture.nam").replace(/[\\/:*?"<>|]/g, "_");
    return name.toLowerCase().endsWith(".nam") ? name : name + ".nam";
  }
}

/** Returns the output path. */
function outputPath(result: NamConvertOutput): string | null {
  const paths = result.paths;
  if (Array.isArray(paths) && typeof paths[0] === "string") return paths[0];
  const entries = result.entries;
  if (!Array.isArray(entries) || !entries.length) return null;
  const first = entries[0] as { path?: unknown } | null;
  return typeof first?.path === "string" ? first.path : null;
}
