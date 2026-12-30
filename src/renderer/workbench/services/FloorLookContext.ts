// Shared context for the Floor look service and its helper modules.

import type { WorkbenchViewState } from "../../../domain/workbench/chain/layout";
import type { BlockFactsService } from "./BlockFactsService";
import type { LookViewModel } from "../view-models";
import type { ServerSnapshot } from "./ServerSnapshotStore";

export interface FloorLookDeps {
  server: ServerSnapshot;
  view: () => WorkbenchViewState;
  setLookView: (view: LookViewModel | null) => void;
  dispatchTool: (half: string | null | undefined) => void;
  blockFacts: BlockFactsService;
  ask: (name: string, value?: unknown) => void;
  setlistOf: () => number | null;
  number3: (value: number) => string;
  modeWord: (floor: string, demo: string) => string;
  tabDot: (floor: unknown) => unknown;
}

export interface FloorLookState {
  scope: string;
  part: string;
  kind: string;
  find: string;
  followed: string;
  shown: string;
}

export interface FloorLookContext {
  deps: FloorLookDeps;
  state: FloorLookState;
}

export interface FloorLookOp {
  kind: string;
  scope?: string;
  name?: string | null;
  category?: string;
  id?: string | null;
}
