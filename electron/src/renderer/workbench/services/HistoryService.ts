// Undo/redo availability and the immediate feedback shown while HX Edit catches up with an Undo or a Replace.

import { sameBlock, workbenchOwnSteps, workbenchRedo, workbenchUndoRedo } from "../../../domain/workbench";
import type { Block } from "../../../shared/types/preset";
import type { ServerSnapshot } from "./ServerSnapshotStore";

interface StepRecord {
  dsp: number;
  id: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  until: number;
  at?: number;
}

interface UndoFeedback {
  action: string;
  from?: number | null;
  until: number;
}

interface UndoShow {
  dsp: number;
  id: string;
  values: Record<string, unknown>;
  from?: number | null;
  until: number;
}

export interface HistoryServiceDeps {
  server: ServerSnapshot;
  ask: (name: string, value?: unknown) => void;
  render: () => void;
  clearHeld: () => void;
  clearSnapHeld: () => void;
  onUndoApplied: () => void;
  now?: () => number;
}

export class HistoryService {
  private lastStep: StepRecord | null = null;
  private undoShow: UndoShow | null = null;
  private undoBusy: UndoFeedback | null = null;
  private redoTrack: { preset?: string; at?: number | null; top?: number | null; redo?: boolean } | null = null;
  private redoAskedAt = 0;
  private ownSteps: { preset: string; at: number | null; steps: number | null } | null = null;

  /** Initializes the HistoryService instance and its dependencies. */
  constructor(private readonly deps: HistoryServiceDeps) {}

  /** Implements the `noteStep` helper in the history service module. */
  noteStep(block: Block, before: Record<string, unknown>, after: Record<string, unknown>): void {
    this.lastStep = { dsp: block.dsp, id: block.id, before, after, until: this.now() + 4000 };
  }

  /** Implements the `settleStep` helper in the history service module. */
  settleStep(): void {
    if (!this.lastStep || !this.deps.server.state) return;
    const state = this.deps.server.state;
    const block = state.blocks.find((entry) => sameBlock(entry, this.lastStep as { dsp: number; id: string }));
    if (!block) {
      this.lastStep = null;
      return;
    }
    if (this.lastStep.at === undefined) {
      if (holdsAll(block, this.lastStep.after)) this.lastStep.at = state.undoAt as number | undefined;
      else if (this.now() > this.lastStep.until) this.lastStep = null;
      return;
    }
    if (!holdsAll(block, this.lastStep.after) || state.undoAt !== this.lastStep.at) this.lastStep = null;
  }

  /** Implements the `undo` helper in the history service module. */
  undo(action: string): void {
    const state = this.deps.server.state;
    this.undoBusy = { action, from: state ? state.undoAt : null, until: this.now() + 3000 };
    this.deps.clearHeld();
    this.deps.clearSnapHeld();
    if (
      action === "undo" &&
      state &&
      this.lastStep &&
      this.lastStep.at !== undefined &&
      state.undoAt === this.lastStep.at
    ) {
      const block = state.blocks.find((entry) => sameBlock(entry, this.lastStep as { dsp: number; id: string }));
      if (block && holdsAll(block, this.lastStep.after)) {
        this.undoShow = {
          dsp: block.dsp,
          id: block.id,
          values: this.lastStep.before,
          from: state.undoAt,
          until: this.now() + 3000,
        };
        Object.assign(block, this.lastStep.before);
        state.redo = true;
        state.values = {};
        this.lastStep = null;
        this.deps.onUndoApplied();
      }
    }
    if (action === "redo") this.redoAskedAt = this.now();
    this.deps.ask(action);
    if (this.deps.server.catalog && state) this.deps.render();
  }

  /** Implements the `settleUndo` helper in the history service module. */
  settleUndo(): void {
    const state = this.deps.server.state;
    if (this.undoBusy && (!state || state.undoAt !== this.undoBusy.from || this.now() > this.undoBusy.until))
      this.undoBusy = null;
    if (!this.undoShow || !state) return;
    if (state.undoAt !== this.undoShow.from || this.now() > this.undoShow.until) {
      this.undoShow = null;
      return;
    }
    const block = state.blocks.find((entry) => sameBlock(entry, this.undoShow as { dsp: number; id: string }));
    if (block) {
      Object.assign(block, this.undoShow.values);
      state.redo = true;
      state.values = {};
    }
  }

  /** Implements the `update` operation. */
  update(state: { undoAt?: number; undoSize?: number; preset?: { setlist: number; number: number } | null }): void {
    const preset = state.preset ? state.preset.setlist + ":" + state.preset.number : "";
    this.ownSteps = workbenchOwnSteps(this.ownSteps, state.undoAt, preset, state.undoSize);
    this.redoTrack = workbenchRedo(
      this.redoTrack,
      this.ownSteps.steps,
      this.ownSteps.preset,
      this.now() - this.redoAskedAt < 3000,
    );
  }

  /** Implements the `offers` helper in the history service module. */
  offers(state: { undo?: unknown; redo?: unknown }): { undo: boolean; redo: boolean } {
    return workbenchUndoRedo(state.undo, state.redo, this.ownSteps, this.redoTrack);
  }

  /** Checks whether the value is a busy. */
  isBusy(action: string): boolean {
    return !!this.undoBusy && this.undoBusy.action === action;
  }

  /** Implements the `now` helper in the history service module. */
  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }
}

/** Implements the `holdsAll` helper in the history service module. */
function holdsAll(block: Block, values: Record<string, unknown>): boolean {
  return Object.keys(values).every((key) => (block[key] ?? null) === values[key]);
}
