// Focus Mode wrapper around the shared Snapshot values panel, shown only for the compatible Lite-family blocks.

import type { Block } from "../../../shared/types/preset";
import type { ParamShape } from "../../shared/controls/useParamDrag";
import type { InspectorState } from "../../workbench/models";
import WorkbenchSnapshotAmpsPanel from "../../workbench/components/inspector/SnapshotAmpsPanel";
import { focusSnapshotAmpView } from "../services/SnapshotAmpService";
import type { FocusPresetState } from "../models";

/** Shows the same Amp-per-snapshot controls that the Workbench Snapshot values tab uses. */
export default function SnapshotAmpsPanel({
  block,
  params,
  state,
  ask,
}: {
  block: Block | null;
  params: ParamShape[];
  state: FocusPresetState | null;
  ask: (name: string, value?: unknown) => void;
}) {
  if (!focusSnapshotAmpView(block, params, state)) return null;
  return (
    <WorkbenchSnapshotAmpsPanel block={block} params={params} state={state as unknown as InspectorState} ask={ask} />
  );
}
