// Shared mutable state and narrow dependencies for the Level operation modules.

import type { INamProcessor } from "../../domain/backend/nam";
import type { LevelRow, LevelStateName, LevelUndoRecord } from "../../domain/backend/live/levels/types";
import type { LevelGuitarStore } from "./LevelGuitarStore";
import type { LevelUndoStore } from "./LevelUndoStore";
import type { LiveLevelsSession } from "./LiveLevelsSession";

export class LevelRuntimeState {
  running: LevelStateName | null = null;
  rows: LevelRow[] = [];
  skipped: Record<number, number[]> = {};
  progress = "";
  fraction: number | null = null;
  message = "";
  error: string | null = null;
  undo: LevelUndoRecord | null = null;
  cancelRequested = false;
  jobId = "";
  counter = 0;
  closed = false;
  task: Promise<void> | null = null;
}

export interface LevelsRuntime {
  readonly session: LiveLevelsSession;
  readonly processor?: INamProcessor;
  readonly store: LevelGuitarStore;
  readonly undoStore: LevelUndoStore;
  readonly sleep: (milliseconds: number) => Promise<void>;
  readonly now: () => Date;
  readonly findNamInput: () => string | null;
  readonly state: LevelRuntimeState;
  nextJobId(prefix: string): string;
  notify(): void;
  trace(line: string): void;
}
