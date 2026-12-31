// React hook that drives the preset save flow, including confirmation and asynchronous save state.

import { useWorkbenchRuntime, useWorkbenchStore } from "../WorkbenchContext";
import type { PresetBarModel } from "../models";

export interface SaveFlowHook {
  save(): void;
  unsaved: boolean;
  holding: boolean;
  saveLabel: string;
}

// The save flow's page-side state (unsaved mark, confirmation, a held save) is computed by the
// engine and published as context UI; the commands stay the engine's action object.
export function useSaveFlow(): SaveFlowHook {
  const { actions } = useWorkbenchRuntime();
  const storedBar = useWorkbenchStore((state) => state.presetBar);
  const bar: Partial<PresetBarModel> = storedBar || {};
  return {
    /** Implements the `save` operation. */
    save: () => actions.savePreset(),
    unsaved: !!bar.edited,
    holding: !!bar.holding,
    saveLabel: bar.saveLabel || "Save",
  };
}
