// The one-level Undo Last record, kept beside the other Level files so a restart can still undo.

import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";

import type { LevelUndoRecord } from "../../domain/backend/live/levels/types";
import { normalizeUndoRecord } from "../../domain/backend/live/levels/plan";
import { writeJsonAtomic } from "./AtomicFile";

const UNDO_FILE = "live-level-undo.json";

export class LevelUndoStore {
  readonly file: string;

  /** Initializes the LevelUndoStore instance and its dependencies. */
  constructor(folder: string) {
    this.file = path.join(folder, UNDO_FILE);
  }

  /** Implements the `load` operation. */
  load(): LevelUndoRecord | null {
    try {
      return normalizeUndoRecord(JSON.parse(readFileSync(this.file, "utf8")));
    } catch {
      return null;
    }
  }

  /** Implements the `save` operation. */
  async save(record: LevelUndoRecord | null): Promise<void> {
    if (!record) {
      await rm(this.file, { force: true }).catch(() => undefined);
      return;
    }
    await writeJsonAtomic(this.file, record, { indent: 1 });
  }
}
