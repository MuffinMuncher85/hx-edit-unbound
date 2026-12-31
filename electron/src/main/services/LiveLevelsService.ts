// The live Level service: owns the single job state and page view, and delegates scan, apply/undo
// and guitar recording to focused operation modules.

import type { INamProcessor } from "../../domain/backend/nam";
import type { ServerMessage } from "../../shared/protocol/messages";
import { notice, sessionMessage } from "../../domain/backend/session/messages";
import type { LevelStateName, LevelView } from "../../domain/backend/live/levels/types";
import { parseTrims, validPresetNumbers } from "../../domain/backend/live/levels/plan";
import { errorText } from "./LiveOptimizeShared";
import type { LiveLevelsSession } from "./LiveLevelsSession";
import { LevelGuitarStore } from "./LevelGuitarStore";
import { LevelUndoStore } from "./LevelUndoStore";
import { LevelRuntimeState } from "./LevelsRuntime";
import type { LevelsRuntime } from "./LevelsRuntime";
import { runApply, runUndo } from "./LevelsApplyOperation";
import type { LevelChange } from "./LevelsApplyOperation";
import { runRecord, removeGuitar } from "./LevelsRecordOperation";
import { runScan } from "./LevelsScanOperation";
import { resolveScanSource, scanSnapshotMode } from "./LevelsSources";
import { buildLevelView } from "./LevelsView";
import { findListenNamInput } from "./LiveListenSource";

export interface LiveLevelsServiceOptions {
  session: LiveLevelsSession;
  processor?: INamProcessor;
  folder: string;
  env?: Record<string, string | undefined>;
  homeDir?: string;
  platform?: NodeJS.Platform;
  now?: () => Date;
  sleep?: (milliseconds: number) => Promise<void>;
  findNamInput?: () => string | null;
  status?: () => Record<string, unknown>;
  emit?: (messages: ServerMessage[]) => void;
  trace?: (line: string) => void;
}

/** Implements the `WAIT` helper in the live levels service module. */
const WAIT = (milliseconds: number): Promise<void> =>
  new Promise((resolveWait) => setTimeout(resolveWait, milliseconds));

export class LiveLevelsService implements LevelsRuntime {
  readonly session: LiveLevelsSession;
  readonly processor?: INamProcessor;
  readonly store: LevelGuitarStore;
  readonly undoStore: LevelUndoStore;
  readonly sleep: (milliseconds: number) => Promise<void>;
  readonly now: () => Date;
  readonly findNamInput: () => string | null;
  readonly state = new LevelRuntimeState();
  readonly trace: (line: string) => void;
  private readonly statusProvider?: () => Record<string, unknown>;
  private readonly emitMessages?: (messages: ServerMessage[]) => void;

  /** Initializes the LiveLevelsService instance and its dependencies. */
  constructor(options: LiveLevelsServiceOptions) {
    this.session = options.session;
    this.processor = options.processor;
    this.store = new LevelGuitarStore({
      folder: options.folder,
      ...(options.env ? { env: options.env } : {}),
      ...(options.homeDir ? { homeDir: options.homeDir } : {}),
      ...(options.platform ? { platform: options.platform } : {}),
    });
    this.undoStore = new LevelUndoStore(options.folder);
    this.state.undo = this.undoStore.load();
    this.sleep = options.sleep ?? WAIT;
    this.findNamInput =
      options.findNamInput ??
      (() =>
        findListenNamInput({
          ...(options.env ? { env: options.env } : {}),
          ...(options.homeDir ? { homeDir: options.homeDir } : {}),
          ...(options.platform ? { platform: options.platform } : {}),
        }));
    this.statusProvider = options.status;
    this.emitMessages = options.emit;
    this.trace = options.trace ?? (() => undefined);
    this.now = options.now ?? (() => new Date());
  }

  /** Checks whether the value is a busy. */
  isBusy(): boolean {
    return this.state.running !== null;
  }

  /** Implements the `settled` helper in the live levels service module. */
  settled(): Promise<void> {
    return this.state.task ?? Promise.resolve();
  }

  /** Implements the `view` helper in the live levels service module. */
  view(): LevelView {
    return buildLevelView(this);
  }

  /** Implements the `handle` operation. */
  handle(doing: string, value: unknown): ServerMessage[] | Promise<ServerMessage[]> {
    try {
      if (doing === "levelScan") return this.scan(readArgument(value));
      if (doing === "levelApply") return this.apply(readArgument(value));
      if (doing === "levelUndo") return this.undoLast();
      if (doing === "levelGuitar") return this.record(String(value ?? "").slice(0, 40));
      if (doing === "levelGuitarRemove") return removeGuitar(this, value);
      if (doing === "levelCancel") return this.cancel();
      return notice("That Level action is not available.");
    } catch (error) {
      return this.failure(error);
    }
  }

  /** Implements the `cancel` operation. */
  cancel(): ServerMessage[] {
    this.state.cancelRequested = true;
    if (this.state.jobId) this.processor?.cancel(this.state.jobId);
    return [];
  }

  /** Implements the `close` operation. */
  async close(): Promise<void> {
    this.state.closed = true;
    this.cancel();
    await this.settled();
  }

  /** Implements the `nextJobId` helper in the live levels service module. */
  nextJobId(prefix: string): string {
    this.state.counter += 1;
    return `${prefix}-${this.state.counter}`;
  }

  /** Implements the `notify` operation. */
  notify(): void {
    if (!this.emitMessages) return;
    const messages = [...this.session.messages()];
    const status = this.statusProvider?.();
    if (status) messages.push(sessionMessage("status", status));
    this.emitMessages(messages);
  }

  /** Implements the `scan` helper in the live levels service module. */
  private scan(value: Record<string, unknown>): ServerMessage[] {
    if (this.state.closed) return notice("The live session is closed.");
    if (this.state.running) return notice("Levels is busy; wait for it or Cancel.");
    if (!this.processor) return notice("The NAM audio worker is not available.");
    let numbers = validPresetNumbers(value["presets"]);
    if (!numbers.length) numbers = [this.session.presetRef().preset];
    const snapshots = scanSnapshotMode(value["snapshots"]);
    const signal = typeof value["signal"] === "string" ? value["signal"] : null;
    const source = resolveScanSource(this, signal);
    return this.start("scanning", "Scan", () => runScan(this, numbers, snapshots, source));
  }

  /** Implements the `apply` operation. */
  private apply(value: Record<string, unknown>): ServerMessage[] {
    if (this.state.closed) return notice("The live session is closed.");
    if (this.state.running) return notice("Levels is busy; wait for it or Cancel.");
    if (!this.processor) return notice("The NAM audio worker is not available.");
    const changes = readLevelChanges(value["changes"]);
    if (!changes.length) return notice("Nothing to apply.");
    return this.start("applying", "Apply", () => runApply(this, changes, changes.length > 1));
  }

  /** Implements the `undoLast` helper in the live levels service module. */
  private undoLast(): ServerMessage[] {
    if (this.state.closed) return notice("The live session is closed.");
    if (this.state.running) return notice("Levels is busy; wait for it or Cancel.");
    const record = this.state.undo;
    if (!record || !record.presets.length) return notice("Nothing to undo.");
    return this.start("undoing", "Undo", () => runUndo(this, record));
  }

  /** Implements the `record` helper in the live levels service module. */
  private record(name: string): ServerMessage[] {
    if (this.state.closed) return notice("The live session is closed.");
    if (this.state.running) return notice("Levels is busy; wait for it or Cancel.");
    if (!this.processor) return notice("The NAM audio worker is not available.");
    return this.start("recording", "Recording", () => runRecord(this, name));
  }

  /** Implements the `start` operation. */
  private start(kind: LevelStateName, label: string, work: () => Promise<void>): ServerMessage[] {
    const state = this.state;
    state.running = kind;
    state.error = null;
    state.message = "";
    state.progress = "";
    state.fraction = null;
    state.cancelRequested = false;
    state.jobId = "";
    this.notify();
    const task = work()
      .catch((error) => {
        if (!state.cancelRequested) {
          state.error = errorText(error);
          state.message = `${label} stopped: ${state.error}`;
        }
      })
      .finally(() => {
        state.running = null;
        state.progress = "";
        state.fraction = null;
        state.jobId = "";
        state.task = null;
        this.notify();
      });
    state.task = task;
    return [];
  }

  /** Implements the `failure` helper in the live levels service module. */
  private failure(error: unknown): ServerMessage[] {
    const text = errorText(error);
    this.state.error = text;
    this.state.message = text;
    this.notify();
    return notice(text);
  }
}

/** Reads the argument. */
function readArgument(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Reads the level changes. */
function readLevelChanges(value: unknown): LevelChange[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const out: LevelChange[] = [];
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const number = Number(key);
    if (!Number.isInteger(number) || number < 0 || number >= 128) continue;
    const trims = parseTrims(raw);
    if (!trims || !Object.keys(trims).length) continue;
    out.push({ number, trims });
  }
  return out;
}
