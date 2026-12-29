import { useWorkbench } from "../WorkbenchContext";
import type { PresetRenameModel, SnapshotRenameModel } from "../models";

export interface RenameHook {
  preset: PresetRenameModel | null;
  snapshot: SnapshotRenameModel | null;
  beginPreset(): void;
  finishPreset(value: string): void;
  cancelPreset(): void;
  beginSnapshot(index: number): void;
  finishSnapshot(value: string): void;
  cancelSnapshot(): void;
}

// Preset and snapshot inline-rename state from the Workbench context UI (the engine evaluates
// the names and the limits; these bindings are what the feature components call).
export function useRename(): RenameHook {
  const { ui, actions } = useWorkbench();
  return {
    preset: ui.presetRename || null,
    snapshot: ui.snapshotRename || null,
    beginPreset: () => actions.beginPresetRename(),
    finishPreset: (value) => actions.finishPresetRename(value),
    cancelPreset: () => actions.cancelPresetRename(),
    beginSnapshot: (index) => actions.beginSnapshotRename(index),
    finishSnapshot: (value) => actions.finishSnapshotRename(value),
    cancelSnapshot: () => actions.cancelSnapshotRename(),
  };
}
