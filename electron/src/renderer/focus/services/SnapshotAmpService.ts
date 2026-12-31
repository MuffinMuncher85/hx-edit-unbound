// Focus Mode adapter for the shared snapshot-amp view model. Focus state has the same capture/snapshot fields as the
// Workbench inspector but its assign record is looser, so this narrows it only at the shared view boundary.

import type { Block } from "../../../shared/types/preset";
import type { ParamShape } from "../../shared/controls/useParamDrag";
import { snapshotAmpView, type SnapshotAmpView } from "../../workbench/services/SnapshotAmpService";
import type { InspectorState } from "../../workbench/models";
import type { FocusPresetState } from "../models";

/** Returns the shared Amp-per-snapshot view or null when Focus's selected block cannot offer it. */
export function focusSnapshotAmpView(
  block: Block | null,
  params: ParamShape[],
  state: FocusPresetState | null,
): SnapshotAmpView | null {
  return snapshotAmpView(block, params, state as unknown as InspectorState | null);
}
