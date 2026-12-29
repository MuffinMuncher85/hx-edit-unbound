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

  constructor(
    state: PresetNavigationState,
    deps: PresetNavigationDeps,
    views: PresetNavigationViewService,
    isPresetListOpen: () => boolean,
  ) {
    this.ctx = { state, deps, views, isPresetListOpen };
  }

  leaveAnswer(answer: string | null | undefined): void {
    presetLeaveAnswer(this.ctx, answer);
  }

  confirmSavePreset(): void {
    presetConfirmSave(this.ctx);
  }

  savePreset(then?: (() => void) | null): void {
    presetSave(this.ctx, then);
  }

  holdSave(): void {
    presetHoldSave(this.ctx);
  }

  loadPreset(target: number | "previous" | "next" | { setlist: number; number: number }): void {
    presetLoad(this.ctx, target);
  }

  lookAtSetlist(index: number): void {
    presetLookAtSetlist(this.ctx, index);
  }

  settleLook(now?: boolean): void {
    presetSettleLook(this.ctx, now);
  }

  letLookGo(): boolean {
    return presetLetLookGo(this.ctx);
  }

  tick(): void {
    presetTick(this.ctx);
  }

  handleState(before: string, after: string): void {
    presetHandleState(this.ctx, before, after);
  }
}
