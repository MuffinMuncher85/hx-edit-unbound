// Levels workflow DTOs.

export interface LevelPresetRow {
  key: string;
  name?: string;
  offset?: number;
  [key: string]: unknown;
}

export interface LevelsState {
  rows?: LevelPresetRow[];
  running?: boolean;
  [key: string]: unknown;
}
