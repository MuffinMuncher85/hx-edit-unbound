// Shapes of the local session's Levels payloads (LevelFlow) and the page's kept preferences.

import type { LevelRow as DomainLevelRow } from '../../../domain/workbench';

export interface LevelGuitar {
  id: string;
  name: string;
}

export interface LevelCurrent {
  preset?: { preset: number; setlist?: number; name?: string };
}

export interface LevelUndo {
  presets: number[];
  saved?: boolean;
  when?: string;
  with?: string;
}

export interface LevelRow extends DomainLevelRow {
  snapName?: string;
  key?: string;
  held?: string;
  now?: number;
  after?: number | null;
  change?: number | null;
  offset?: number;
  output?: number | null;
  use?: boolean;
}

export interface LevelPlanRow extends LevelRow {
  key: string;
  now: number | undefined;
  offset: number;
  after: number | null;
  change: number | null;
  held: string;
  output: number | null;
  use: boolean;
}

export interface LevelingState {
  rows?: LevelRow[];
  guitars?: LevelGuitar[];
  nam?: boolean;
  lastGuitar?: string;
  running?: string | null;
  progress?: string;
  fraction?: number;
  current?: LevelCurrent;
  undo?: LevelUndo;
  leveled?: Record<string, { when: string; with?: string }>;
  skipped?: Record<number, number[]>;
  busy?: boolean;
  [key: string]: unknown;
}

export interface LevelPrefs {
  metric: string;
  target: string;
  custom: number | string | null;
  snapshots: string;
  signal: string;
  offsets: Record<string, { dB?: number; when?: string }>;
}
