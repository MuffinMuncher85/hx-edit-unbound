// TONE3000 tray and publishable-key DTOs.

import type { CaptureAddress, CaptureTransferTargetBlock, CaptureVersionRef, PresetContext } from "./floorCapture";

export interface ToneTrayState {
  [key: string]: unknown;
}

/** One frozen audition: the exact capture/profile heard and the temporary destination it owns. */
export interface ToneAudition {
  auditionId: string;
  capture: CaptureVersionRef;
  profile: { modelId: number | null; name: string };
  contentIdentity: string;
  targetBlock: CaptureTransferTargetBlock;
  presetContext: PresetContext;
  previewAddress: CaptureAddress;
}
