// The narrow Level session boundary over the live worker's USB editor and decoded preset state.
// Preset, snapshot, routing and history mutations stay here so the Level service never touches USB.

import { snapshotAction } from "../../domain/backend/live/liveSnapshotActions";
import { OUTPUT_SYMBOL } from "../../domain/backend/live/liveModels";
import type { LiveHost } from "../../domain/backend/live/liveTypes";
import type { LevelPresetRef } from "../../domain/backend/live/levels/types";
import type { SessionModelParam } from "../../domain/backend/session/types";
import type { CurrentPreset } from "../../domain/backend/usb/editor";
import type { ServerMessage } from "../../shared/protocol/messages";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class LiveLevelsSession {
  constructor(private readonly host: LiveHost) {}

  get state() {
    return this.host.state;
  }

  get sections() {
    return this.host.sections;
  }

  get blob(): Uint8Array {
    return this.host.blob;
  }

  get currentPreset() {
    return this.host.currentPreset;
  }

  setCurrentPreset(preset: CurrentPreset): void {
    this.host.currentPreset = preset;
  }

  get snapshots(): string[] {
    return this.host.state.snapshots;
  }

  get presetNames(): string[] {
    return this.host.state.presets;
  }

  get snapshotIndex(): number {
    return this.host.state.snapshot ?? 0;
  }

  get undoBlobs(): Uint8Array[] {
    return this.host.undoBlobs;
  }

  get redoBlobs(): Uint8Array[] {
    return this.host.redoBlobs;
  }

  presetRef(): LevelPresetRef {
    const preset = this.host.state.preset;
    return { setlist: preset.setlist, preset: preset.number, name: preset.name };
  }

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

  commit(previous?: Uint8Array): void {
    this.host.commitBlob(previous);
  }

  adopt(blob: Uint8Array): void {
    const selected = this.host.state.selected ? { ...this.host.state.selected } : null;
    this.host.adopt(blob);
    if (selected) {
      this.host.state.selected = selected;
      this.host.syncSelected();
    }
  }

  setEditBuffer(blob: Uint8Array): void {
    this.host.editor.setEditBuffer(blob, 0.4);
  }

  refresh(): void {
    this.host.refresh();
  }

  save(): string | null {
    const preset = this.host.state.preset;
    const setlist = this.host.currentPreset.setlist ?? preset.setlist ?? 0;
    const number = this.host.currentPreset.preset ?? preset.number ?? 0;
    const name = this.host.currentPreset.name || preset.name || "";
    try {
      this.host.editor.savePreset(setlist, number, name);
      this.host.currentPreset.modified = false;
      return null;
    } catch (error) {
      return `The unit did not save the preset: ${errorText(error)}`;
    }
  }

  messages(): ServerMessage[] {
    return this.host.messages();
  }

  push(...messages: ServerMessage[]): void {
    this.host.push(...messages);
  }

  trace(message: string): void {
    this.host.trace?.(message);
  }
}
