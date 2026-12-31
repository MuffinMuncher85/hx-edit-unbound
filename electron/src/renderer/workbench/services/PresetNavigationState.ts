// The mutable preset-navigation state owned by the service and updated by the save/load flow.

import type { PendingName } from "../../../domain/workbench/presets/names";
import type { SavedMark } from "../../../domain/workbench/presets/save-state";
import type { LeaveRequest, RenameAsked, RenameState, SaveHeld } from "./PresetNavigationTypes";

export class PresetNavigationState {
  snapGroup: number | null = null;
  snapRename: RenameState | null = null;
  presetRename: RenameState | null = null;
  renamed: { index: number; name: string; preset: string; until: number } | null = null;
  pendingName: PendingName | null = null;
  renameAsked: RenameAsked | null = null;
  savedMark: SavedMark = { key: "", at: null };
  leaving = false;
  saveHeld: SaveHeld | null = null;
  saveConfirming = false;
  leaveRequest: LeaveRequest | null = null;
  leaveSeq = 0;
  lookAt: number | null = null;
  loadedNames: { setlist: number | null; names: unknown[] | null } = { setlist: null, names: null };
  readonly seenNames: Record<number, unknown[]> = {};
  backTries = { word: "", count: 0 };
  backAskedAt = 0;
  holdLookUntil = 0;
  seenClearNote = 0;
}
