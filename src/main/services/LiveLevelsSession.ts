// The narrow Level session boundary over the live worker's USB editor and decoded preset state.
// Preset, snapshot, routing and history mutations stay here so the Level service never touches USB.

import { snapshotAction } from "../../domain/backend/live/liveSnapshotActions";
import { OUTPUT_SYMBOL } from "../../domain/backend/live/liveModels";
import type { LiveHost } from "../../domain/backend/live/liveTypes";
import type { LevelPresetRef } from "../../domain/backend/live/levels/types";
import type { SessionModelParam } from "../../domain/backend/session/types";
import type { CurrentPreset } from "../../domain/backend/usb/editor";
import type { ServerMessage } from "../../shared/protocol/messages";

/** Returns the error text. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class LiveLevelsSession {
  /** Initializes the LiveLevelsSession instance and its dependencies. */
  constructor(private readonly host: LiveHost) {}

  /** Returns the state value. */
  get state() {
    return this.host.state;
  }

  /** Returns the sections value. */
  get sections() {
    return this.host.sections;
  }

  /** Returns the blob value. */
  get blob(): Uint8Array {
    return this.host.blob;
  }

  /** Returns the current preset value. */
  get currentPreset() {
    return this.host.currentPreset;
  }

  /** Sets the current preset. */
  setCurrentPreset(preset: CurrentPreset): void {
    this.host.currentPreset = preset;
  }

  /** Returns the snapshots value. */
  get snapshots(): string[] {
    return this.host.state.snapshots;
  }

  /** Returns the preset names value. */
  get presetNames(): string[] {
    return this.host.state.presets;
  }

  /** Returns the snapshot index value. */
  get snapshotIndex(): number {
    return this.host.state.snapshot ?? 0;
  }

  /** Returns the undo blobs value. */
  get undoBlobs(): Uint8Array[] {
    return this.host.undoBlobs;
  }

  /** Returns the redo blobs value. */
  get redoBlobs(): Uint8Array[] {
    return this.host.redoBlobs;
  }

  /** Implements the `presetRef` helper in the live levels session module. */
  presetRef(): LevelPresetRef {
    const preset = this.host.state.preset;
    return { setlist: preset.setlist, preset: preset.number, name: preset.name };
  }

  /** Implements the `outputParams` helper in the live levels session module. */
  outputParams(): SessionModelParam[] {
    return this.host.catalog.models?.[OUTPUT_SYMBOL]?.params ?? [];
  }

  /** Load a stored preset through the same path the page's preset action uses. */
  loadPreset(number: number, setlist?: number): void {
    const targetSetlist = setlist ?? this.host.currentPreset.setlist ?? 0;
    this.host.undoBlobs.length = 0;
    this.host.redoBlobs.length = 0;
    this.host.currentPreset = this.host.editor.loadPreset(number, targetSetlist, 0.8);
    this.host.looking = null;
    this.host.adopt(this.host.editor.editBuffer());
  }

  /** Switch the edit buffer to a snapshot without crossing the page protocol. */
  switchSnapshot(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.host.state.snapshots.length) {
      throw new Error("That snapshot is not in the unit's preset.");
    }
    if (index !== (this.host.state.snapshot ?? 0)) snapshotAction(this.host, index);
  }

  /** Implements the `commit` operation. */
  commit(previous?: Uint8Array): void {
    this.host.commitBlob(previous);
  }

  /** Implements the `adopt` helper in the live levels session module. */
  adopt(blob: Uint8Array): void {
    const selected = this.host.state.selected ? { ...this.host.state.selected } : null;
    this.host.adopt(blob);
    if (selected) {
      this.host.state.selected = selected;
      this.host.syncSelected();
    }
  }

  /** Sets the edit buffer. */
  setEditBuffer(blob: Uint8Array): void {
    this.host.editor.setEditBuffer(blob, 0.4);
  }

  /** Implements the `refresh` helper in the live levels session module. */
  refresh(): void {
    this.host.refresh();
  }

  /** Implements the `save` operation. */
  save(): string | null {
    const preset = this.host.state.preset;
    const setlist = this.host.currentPreset.setlist ?? preset.setlist ?? 0;
    const number = this.host.currentPreset.preset ?? preset.number ?? 0;
    const name = this.host.currentPreset.name || preset.name || "";
    try {
      this.host.editor.savePreset(setlist, number, name);
      this.host.currentPreset.modified = false;
      this.host.metronomeDirty = false;
      return null;
    } catch (error) {
      return `The unit did not save the preset: ${errorText(error)}`;
    }
  }

  /** Implements the `messages` helper in the live levels session module. */
  messages(): ServerMessage[] {
    return this.host.messages();
  }

  /** Implements the `push` helper in the live levels session module. */
  push(...messages: ServerMessage[]): void {
    this.host.push(...messages);
  }

  /** Implements the `trace` helper in the live levels session module. */
  trace(message: string): void {
    this.host.trace?.(message);
  }
}
