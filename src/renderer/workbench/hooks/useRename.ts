// React hook that manages inline preset rename state and submit or cancel behavior.

import { useWorkbenchRuntime, useWorkbenchStore } from "../WorkbenchContext";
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
  const { actions } = useWorkbenchRuntime();
  const presetRename = useWorkbenchStore((state) => state.presetRename);
  const snapshotRename = useWorkbenchStore((state) => state.snapshotRename);
  return {
    preset: presetRename || null,
    snapshot: snapshotRename || null,
    /** Implements the `beginPreset` helper in the use rename module. */
    beginPreset: () => actions.beginPresetRename(),
    /** Implements the `finishPreset` helper in the use rename module. */
    finishPreset: (value) => actions.finishPresetRename(value),
    /** Cancels the preset. */
    cancelPreset: () => actions.cancelPresetRename(),
    /** Implements the `beginSnapshot` helper in the use rename module. */
    beginSnapshot: (index) => actions.beginSnapshotRename(index),
    /** Implements the `finishSnapshot` helper in the use rename module. */
    finishSnapshot: (value) => actions.finishSnapshotRename(value),
    /** Cancels the snapshot. */
    cancelSnapshot: () => actions.cancelSnapshotRename(),
  };
}
