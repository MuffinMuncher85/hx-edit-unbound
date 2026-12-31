// Shared context and clock for the preset navigation flow helpers.

import type { PresetNavigationDeps } from "./PresetNavigationTypes";
import type { PresetNavigationState } from "./PresetNavigationState";
import type { PresetNavigationViewService } from "./PresetNavigationViewService";

export interface PresetFlowContext {
  state: PresetNavigationState;
  deps: PresetNavigationDeps;
  views: PresetNavigationViewService;
  isPresetListOpen: () => boolean;
}

/** Implements the `flowNow` helper in the preset navigation flow types module. */
export function flowNow(deps: PresetNavigationDeps): number {
  return deps.now ? deps.now() : Date.now();
}
