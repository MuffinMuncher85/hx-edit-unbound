// Shared Levels records and source rules. These are the canonical TypeScript shapes described by
// specs/001-phase-6-completion/data-model.md; the live worker owns their persistence and mutation.

export class LevelError extends Error {
  /** Initializes the LevelError instance and its dependencies. */
  constructor(message: string) {
    super(message);
    this.name = "LevelError";
  }
}

export type LevelStateName = "idle" | "scanning" | "applying" | "undoing" | "recording";

export interface LevelPresetRef {
  setlist: number;
  preset: number;
  name: string;
}

export interface LevelSource {
  kind: "guitar" | "nam";
  path: string;
  name: string;
  start: number;
  seconds: number | null;
  peak: number | null;
}

export interface LevelGuitar {
  id: string;
  name: string;
  peak: number;
  when: string;
  file: string;
}

export interface LevelGuitarStoreData {
  guitars: LevelGuitar[];
  last: string | null;
}

export interface LevelScanRequest {
  presets: number[];
  snapshots: "all" | number;
  signal: string | null;
}

export interface LevelRow {
  preset: number;
  setlist: number;
  name: string;
  snapshot: number;
  snapshots: number[];
  snapName: string;
  snapNames: string[];
  lufs?: number;
  peak?: number;
  level?: number;
  note: string;
  varies?: number | null;
  applied?: number | null;
}

export interface LevelUndoOutput {
  dsp: number;
  place: number;
  added: boolean;
  old: number[];
  current: number;
}

export interface LevelUndoPreset {
  preset: LevelPresetRef;
  outputs: LevelUndoOutput[];
}

export interface LevelUndoRecord {
  saved: boolean;
  when: string;
  presets: LevelUndoPreset[];
}

export interface LevelUndoView {
  presets: number[];
  saved?: boolean;
  when?: string;
}

export interface LevelGuitarStoreView {
  guitars: { id: string; name: string; peak: number; when: string }[];
  lastGuitar: string | null;
}

export interface LevelView extends LevelGuitarStoreView {
  running: LevelStateName | null;
  busy: boolean;
  progress: string;
  fraction: number | null;
  rows: LevelRow[];
  skipped: Record<number, number[]>;
  message: string;
  error: string | null;
  current: {
    preset: LevelPresetRef;
    snapshot: number;
    snapshots: { number: number; name: string }[];
  };
  presets: [number, string][];
  undo: LevelUndoView | null;
  nam: boolean;
  leveled: Record<string, unknown>;
}
