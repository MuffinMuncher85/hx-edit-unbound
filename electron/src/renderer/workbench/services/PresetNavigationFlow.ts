// Preset navigation's state flow: Save/leave, setlist browsing, and applying server state updates.

import type { PresetNavigationDeps } from "./PresetNavigationTypes";
import type { PresetFlowContext } from "./PresetNavigationFlowTypes";
import { presetConfirmSave, presetHoldSave, presetLeaveAnswer, presetSave } from "./PresetNavigationLeaveSaveFlow";
import { presetLoad } from "./PresetNavigationLoadFlow";
import type { PresetNavigationState } from "./PresetNavigationState";
import {
  presetHandleState,
  presetLetLookGo,
  presetLookAtSetlist,
  presetSettleLook,
  presetTick,
} from "./PresetNavigationStateFlow";
import type { PresetNavigationViewService } from "./PresetNavigationViewService";

export class PresetNavigationFlow {
  private readonly ctx: PresetFlowContext;

  /** Initializes the PresetNavigationFlow instance and its dependencies. */
  constructor(
    state: PresetNavigationState,
    deps: PresetNavigationDeps,
    views: PresetNavigationViewService,
    isPresetListOpen: () => boolean,
  ) {
    this.ctx = { state, deps, views, isPresetListOpen };
  }

  /** Implements the `leaveAnswer` helper in the preset navigation flow module. */
  leaveAnswer(answer: string | null | undefined): void {
    presetLeaveAnswer(this.ctx, answer);
  }

  /** Implements the `confirmSavePreset` helper in the preset navigation flow module. */
  confirmSavePreset(): void {
    presetConfirmSave(this.ctx);
  }

  /** Saves the preset. */
  savePreset(then?: (() => void) | null): void {
    presetSave(this.ctx, then);
  }

  /** Implements the `holdSave` helper in the preset navigation flow module. */
  holdSave(): void {
    presetHoldSave(this.ctx);
  }

  /** Loads the preset. */
  loadPreset(target: number | "previous" | "next" | { setlist: number; number: number }): void {
    presetLoad(this.ctx, target);
  }

  /** Implements the `lookAtSetlist` helper in the preset navigation flow module. */
  lookAtSetlist(index: number): void {
    presetLookAtSetlist(this.ctx, index);
  }

  /** Implements the `settleLook` helper in the preset navigation flow module. */
  settleLook(now?: boolean): void {
    presetSettleLook(this.ctx, now);
  }

  /** Implements the `letLookGo` helper in the preset navigation flow module. */
  letLookGo(): boolean {
    return presetLetLookGo(this.ctx);
  }

  /** Implements the `tick` helper in the preset navigation flow module. */
  tick(): void {
    presetTick(this.ctx);
  }

  /** Handles the state. */
  handleState(before: string, after: string): void {
    presetHandleState(this.ctx, before, after);
  }
}
