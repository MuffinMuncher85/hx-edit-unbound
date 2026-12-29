// The parsed l6-helix preset layout the .hlx converter reads: DSP grids, paths, lanes, junctions,
// tempo and snapshots.

import { BlobError, decode, grid, type WireMap } from "./helixBlob";
import {
  HlxConvertError,
  K_ATTACH,
  K_BODY,
  K_ENABLED,
  K_GRID,
  K_INLINE_MODEL,
  K_JOIN_BODY,
  K_JUNCTION_MODEL,
  K_JUNCTION_SNAPSHOTS,
  K_KIND,
  K_MODEL,
  K_MODEL_REF,
  K_PAIRED_MODEL,
  K_PAIRED_VALUES,
  K_SETTINGS,
  K_SNAPSHOT_NAME,
  K_SNAPSHOT_NAMED,
  K_SNAPSHOT_SECTION,
  K_SNAPSHOT_SLOTS,
  K_SNAPSHOT_TEMPO,
  K_SNAPSHOT_VALID,
  K_SNAPSHOTS,
  K_SPLIT_BODY,
  K_TEMPO,
  K_VALUES,
  ENTRY_VALUES,
  f32,
  readValues,
  uint,
  whole,
  type HlxSnapshot,
} from "./hlxShared";
import { asMap } from "./wireMsgpack";

const textDecoder = new TextDecoder();

export class Slot {
  /** Initializes the Slot instance and its dependencies. */
  constructor(
    readonly index: number,
    readonly dsp: number,
    readonly local: number,
    readonly raw: unknown,
  ) {}

  /** Implements the `rawMap` helper in the HLX preset module. */
  private rawMap(): WireMap {
    return asMap(this.raw) ?? new Map();
  }

  /** Returns the kind value. */
  get kind(): number {
    const value = this.rawMap().get(K_KIND);
    return whole(value) ? value : -1;
  }

  /** Implements the `body` helper in the HLX preset module. */
  body(): WireMap | null {
    return asMap(this.rawMap().get(K_BODY));
  }

  /** Implements the `junctionBody` helper in the HLX preset module. */
  junctionBody(): WireMap | null {
    const body = this.body();
    if (this.kind === 2) return asMap(body?.get(K_SPLIT_BODY));
    if (this.kind === 3) return asMap(body?.get(K_JOIN_BODY));
    return null;
  }

  /** Implements the `modelBody` helper in the HLX preset module. */
  private modelBody(): WireMap | null {
    return this.kind === 2 || this.kind === 3 ? this.junctionBody() : this.body();
  }

  /** Implements the `modelId` helper in the HLX preset module. */
  modelId(): number | null {
    const body = this.modelBody();
    if (!body) return null;
    const reference = asMap(body.get(K_MODEL_REF));
    if (reference && uint(reference.get(K_MODEL)) !== null) {
      return reference.get(K_MODEL) as number;
    }
    return uint(body.get(K_INLINE_MODEL));
  }

  /** Implements the `pairedId` helper in the HLX preset module. */
  pairedId(): number | null {
    const body = this.body();
    const reference = asMap(body?.get(K_MODEL_REF));
    return reference ? uint(reference.get(K_PAIRED_MODEL)) : null;
  }

  /** Implements the `values` helper in the HLX preset module. */
  values(): number[] {
    const body = this.body();
    if (!body) return [];
    const array = body.get(K_VALUES) ?? body.get(ENTRY_VALUES);
    return readValues(array);
  }

  /** Implements the `pairedValues` helper in the HLX preset module. */
  pairedValues(): number[] {
    const body = this.body();
    return body ? readValues(body.get(K_PAIRED_VALUES)) : [];
  }

  /** Implements the `enabled` helper in the HLX preset module. */
  enabled(): boolean {
    const body = this.body();
    if (!body) return false;
    return (body.has(K_ENABLED) ? body.get(K_ENABLED) : true) === true;
  }
}

export class Lane {
  /** Initializes the Lane instance and its dependencies. */
  constructor(
    readonly branch: number,
    readonly blocks: number[],
    readonly start: number,
    readonly end: number,
  ) {}
}

export class Path {
  input: number | null = null;
  output: number | null = null;
  split: number | null = null;
  join: number | null = null;
  head: number[] = [];
  lanes: Lane[] = [];
  tail: number[] = [];

  /** Implements the `rowBase` helper in the HLX preset module. */
  rowBase(branch: number): number | null {
    if (branch > 0) {
      const lane = this.lanes.find((item) => item.branch === branch);
      return lane ? lane.start : this.split !== null ? this.split + 1 : null;
    }
    if (this.input !== null) return this.input + 1;
    if (this.head.length > 0) return this.head[0] ?? null;
    return this.lanes.length > 0 ? (this.lanes[0]?.start ?? null) : null;
  }
}

export class HlxPreset {
  readonly sections: WireMap;
  readonly slots: Slot[] = [];
  readonly paths: Path[];
  private readonly bases = new Map<number, number>();

  /** Initializes the HlxPreset instance and its dependencies. */
  constructor(sections: WireMap) {
    this.sections = sections;
    let offset = 0;
    for (const dsp of [0, 1] as const) {
      const section = asMap(sections.get(dsp));
      const entries = section?.get(K_GRID);
      if (!Array.isArray(entries)) continue;
      this.bases.set(dsp, offset);
      entries.forEach((raw, local) => {
        this.slots.push(new Slot(offset + local, dsp, local, raw));
      });
      offset += entries.length;
    }
    if (this.slots.length === 0) {
      throw new HlxConvertError("the blob is not a parseable l6-helix document");
    }
    this.paths = this.buildLayout();
  }

  /** Builds the layout. */
  private buildLayout(): Path[] {
    const paths: Path[] = [];
    const main: number[][] = [];
    const lower: number[][] = [];
    let pastSplit = false;
    for (const slot of this.slots) {
      const kind = slot.kind;
      if (kind === 0) {
        const path = new Path();
        path.input = slot.index;
        paths.push(path);
        main.push([]);
        lower.push([]);
        pastSplit = false;
      } else if (kind === 1 && paths.length > 0) {
        paths[paths.length - 1]!.output = slot.index;
      } else if (kind === 2 && paths.length > 0) {
        paths[paths.length - 1]!.split = slot.index;
        pastSplit = true;
      } else if (kind === 3 && paths.length > 0) {
        paths[paths.length - 1]!.join = slot.index;
      } else if ((kind === 6 || kind === 7) && slot.modelId() !== null && paths.length > 0) {
        const blocks = pastSplit ? lower[lower.length - 1] : main[main.length - 1];
        blocks?.push(slot.index);
      }
    }
    paths.forEach((path, number) => {
      const straight = main[number] ?? [];
      const branch = lower[number] ?? [];
      if (path.split === null || branch.length === 0) {
        path.head = [...straight];
        return;
      }
      const splitAt = this.attachOf(path.split) ?? path.input ?? 0;
      const joinAt = path.join !== null ? this.attachOf(path.join) : null;
      const cutoff = joinAt ?? this.slots.length;
      path.head = straight.filter((position) => position < splitAt);
      path.tail = straight.filter((position) => position >= cutoff);
      const upper = straight.filter((position) => position >= splitAt && position < cutoff);
      path.lanes = [
        new Lane(0, upper, splitAt, Math.min(cutoff, this.slots.length)),
        new Lane(1, [...branch], path.split + 1, path.join ?? this.slots.length),
      ];
    });
    return paths;
  }

  /** Implements the `junction` helper in the HLX preset module. */
  private junction(position: unknown): WireMap | null {
    if (!whole(position) || position < 0 || position >= this.slots.length) return null;
    return this.slots[position]?.junctionBody() ?? null;
  }

  /** Implements the `localAttachOf` helper in the HLX preset module. */
  localAttachOf(position: number): number | null {
    const body = this.junction(position);
    return body ? uint(body.get(K_ATTACH)) : null;
  }

  /** Attaches the of. */
  attachOf(position: number): number | null {
    const local = this.localAttachOf(position);
    if (local === null) return null;
    const slot = this.slots[position];
    if (!slot) return null;
    const base = this.bases.get(slot.dsp);
    if (base === undefined || local >= grid(this.sections, slot.dsp).length) return null;
    return base + local;
  }

  /** Returns the junction model. */
  junctionModel(position: number): number | null {
    const body = this.junction(position);
    return body ? uint(body.get(K_JUNCTION_MODEL)) : null;
  }

  /** Implements the `junctionSwitchable` helper in the HLX preset module. */
  junctionSwitchable(position: number): boolean {
    const body = this.junction(position);
    return body ? body.get(K_JUNCTION_SNAPSHOTS) === true : false;
  }

  /** Implements the `slotOf` helper in the HLX preset module. */
  slotOf(pathNumber: number, branch: number, position: number): number | null {
    if (!whole(pathNumber) || pathNumber < 0 || pathNumber >= this.paths.length) return null;
    const base = this.paths[pathNumber]?.rowBase(branch) ?? null;
    return base !== null ? base + position : null;
  }

  /** Implements the `positionOf` helper in the HLX preset module. */
  positionOf(pathNumber: number, slot: number): [number, number] | null {
    if (!whole(pathNumber) || pathNumber < 0 || pathNumber >= this.paths.length) return null;
    const path = this.paths[pathNumber]!;
    for (const lane of path.lanes) {
      if (lane.branch > 0 && lane.start <= slot && slot < lane.end) {
        return [lane.branch, slot - lane.start];
      }
    }
    const base = path.rowBase(0);
    return base !== null && slot >= base ? [0, slot - base] : null;
  }

  /** Implements the `tempo` helper in the HLX preset module. */
  tempo(): number | null {
    const section = asMap(this.sections.get(K_SETTINGS));
    const value = section?.get(K_TEMPO);
    if (typeof value !== "number") return null;
    return f32(value);
  }

  /** Implements the `snapshots` helper in the HLX preset module. */
  snapshots(): HlxSnapshot[] {
    const section = asMap(this.sections.get(K_SNAPSHOT_SECTION));
    const entries = section?.get(K_SNAPSHOTS);
    if (!Array.isArray(entries)) return [];
    return entries.map((entry) => this.snapshotOf(entry));
  }

  /** Implements the `snapshotOf` helper in the HLX preset module. */
  private snapshotOf(entry: unknown): HlxSnapshot {
    if (!(entry instanceof Map)) {
      return { name: "", tempo: null, valid: false, named: false, enabled: [] };
    }
    let rawName = entry.get(K_SNAPSHOT_NAME);
    if (rawName instanceof Uint8Array) rawName = textDecoder.decode(rawName);
    const name = typeof rawName === "string" ? (rawName.split("\0")[0] ?? "") : "";
    const elapsed = entry.get(K_SNAPSHOT_TEMPO);
    const tempo = typeof elapsed === "number" ? f32(elapsed) : null;
    const enabled: (boolean | null)[] = [];
    const pairs = entry.get(K_SNAPSHOT_SLOTS);
    if (Array.isArray(pairs)) {
      for (const pair of pairs) {
        enabled.push(Array.isArray(pair) && pair.length > 1 && typeof pair[1] === "boolean" ? pair[1] : null);
      }
    }
    return {
      name,
      tempo,
      valid: entry.get(K_SNAPSHOT_VALID) === true,
      named: entry.get(K_SNAPSHOT_NAMED) === true,
      enabled,
    };
  }
}

/** Decodes the preset. */
export function decodePreset(blob: Uint8Array, template: boolean): HlxPreset {
  try {
    return new HlxPreset(decode(blob).sections);
  } catch (error) {
    if (!(error instanceof BlobError)) throw error;
    const what = template ? "the live edit buffer" : "the blob";
    throw new HlxConvertError(`${what} is not a parseable l6-helix document`);
  }
}
