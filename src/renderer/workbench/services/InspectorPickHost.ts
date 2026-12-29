// The inspector's shared pick state and callbacks used by its pick rules, commands and picker flow.

import type { ClickTrack } from "../../../domain/workbench/chain/selection";
import type { InspectorPickState } from "./InspectorModels";
import type { InspectorPicking, InspectorServiceDeps, Lined, Replaced, SwapAsked } from "./InspectorTypes";

export interface InspectorPickHost {
  readonly deps: InspectorServiceDeps;
  picking: InspectorPicking | false;
  lined: Lined | null;
  replaced: Replaced | null;
  swapAsked: SwapAsked | null;
  choiceClicks: ClickTrack | null;
  addingTimer: ReturnType<typeof setTimeout> | null;
  pickState: InspectorPickState;
  now(): number;
  publish(): void;
  redrawPick(): void;
  settleAdding(): boolean;
}
