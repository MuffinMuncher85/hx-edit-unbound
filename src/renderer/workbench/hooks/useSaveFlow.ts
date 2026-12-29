// React hook that drives the preset save flow, including confirmation and asynchronous save state.

import { useWorkbench } from "../WorkbenchContext";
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
  const { ui, actions } = useWorkbench();
  const bar = (ui.presetBar || {}) as Partial<PresetBarModel> & { holding?: boolean; saveLabel?: string };
  return {
    /** Implements the `save` operation. */
    save: () => actions.savePreset(),
    unsaved: !!bar.edited,
    holding: !!bar.holding,
    saveLabel: bar.saveLabel || "Save",
  };
}
