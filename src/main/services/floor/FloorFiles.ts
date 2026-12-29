// The Floor tool's handoff files in the library folder. The tool owns floor-sent.json; the app owns its
// own look/seen/restart records and writes them atomically.

import { existsSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";

import {
  FLOOR_CANCEL_SUFFIX,
  FLOOR_LOOK_FILE,
  FLOOR_PARTIAL_SUFFIX,
  FLOOR_SEEN_FILE,
  FLOOR_SEND_FILE,
  FLOOR_SENT_FILE,
  type FloorRecord,
} from "../../../domain/backend/live/floor/types";
import { writeJsonAtomic } from "../AtomicFile";

const RESTART_FILE = "floor-restart.json";

/** Implements the `recordFile` helper in the floor files module. */
function recordFile(value: unknown): FloorRecord | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return value as FloorRecord;
}

export class FloorFiles {
  readonly folder: string;
  readonly sendPath: string;
  readonly sentPath: string;
  readonly lookPath: string;
  readonly seenPath: string;
  readonly restartPath: string;

  /** Initializes the FloorFiles instance and its dependencies. */
  constructor(folder: string) {
    this.folder = folder;
    this.sendPath = path.join(folder, FLOOR_SEND_FILE);
    this.sentPath = path.join(folder, FLOOR_SENT_FILE);
    this.lookPath = path.join(folder, FLOOR_LOOK_FILE);
    this.seenPath = path.join(folder, FLOOR_SEEN_FILE);
    this.restartPath = path.join(folder, RESTART_FILE);
  }

  /** Implements the `read` operation. */
  private read(file: string): FloorRecord | null {
    try {
      return recordFile(JSON.parse(readFileSync(file, "utf8")));
    } catch {
      return null;
    }
  }

  /** Implements the `sent` helper in the floor files module. */
  sent(): FloorRecord | null {
    return this.read(this.sentPath);
  }

  /** Implements the `look` helper in the floor files module. */
  look(): FloorRecord | null {
    return this.read(this.lookPath);
  }

  /** Implements the `seen` helper in the floor files module. */
  seen(): FloorRecord | null {
    return this.read(this.seenPath);
  }

  /** Checks the `hasRecord` condition. */
  hasRecord(record: string): boolean {
    return existsSync(record);
  }

  /** Implements the `partial` helper in the floor files module. */
  partial(record: string): boolean {
    return existsSync(`${record}${FLOOR_PARTIAL_SUFFIX}`);
  }

  /** Cancels the path. */
  cancelPath(record: string): string {
    return `${record}${FLOOR_CANCEL_SUFFIX}`;
  }

  /** Writes the send. */
  async writeSend(store: unknown): Promise<void> {
    await writeJsonAtomic(this.sendPath, store, { indent: 1 });
  }

  /** Writes the look. */
  async writeLook(record: Record<string, unknown>): Promise<void> {
    await writeJsonAtomic(this.lookPath, record, { indent: 1 });
  }

  /** Writes the seen. */
  async writeSeen(record: Record<string, unknown>): Promise<void> {
    await writeJsonAtomic(this.seenPath, record, { indent: 1 });
  }

  /** Implements the `markRestart` helper in the floor files module. */
  async markRestart(): Promise<void> {
    await writeJsonAtomic(this.restartPath, { at: new Date().toISOString() }, { indent: 1 });
  }

  /** Clears the restart. */
  async clearRestart(): Promise<void> {
    await rm(this.restartPath, { force: true }).catch(() => undefined);
  }

  /** Implements the `restartDue` helper in the floor files module. */
  restartDue(): boolean {
    return existsSync(this.restartPath);
  }
}
