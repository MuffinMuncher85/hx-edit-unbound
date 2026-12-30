// Types shared by the inspector service and its view-model builders.

import type { CaptureFacts, ModelFacts } from "./BlockFactsService";
import type { BlockFactsService } from "./BlockFactsService";
import type { ChainService } from "./ChainService";
import type { HistoryService } from "./HistoryService";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import type { InspectorModel } from "../models";

export interface InspectorPickingAdd {
  name: string;
  pics: string[];
  until: number;
  picked: { dsp: number; id: string; until: number } | null;
}

export interface InspectorPicking {
  empty?: boolean;
  block?: boolean;
  endpoint?: boolean;
  adding?: InspectorPickingAdd;
  dsp?: number;
  lane?: number;
  place?: number;
  [key: string]: unknown;
}

export interface InspectorPickItem {
  symbol?: string;
  stereo?: boolean;
  capture?: CaptureFacts;
}

export interface Lined {
  dsp: number;
  id: string;
  symbol?: string | null;
  stereo?: boolean | null;
  slot?: number | null;
  route?: number;
}

export interface Replaced {
  dsp: number;
  id: string;
  was: string;
  symbol?: string | null;
  slot?: number | null;
  route?: number;
  until: number;
  at?: number;
}

export interface SwapAsked {
  dsp: number;
  id: string;
  at: number;
  symbol?: string;
  stereo?: boolean;
  slot?: number;
}

export interface CatalogListFolder {
  name: string;
  models: string[];
}

export interface CatalogListGroup {
  name: string;
  tint?: number[];
  folders: CatalogListFolder[];
}

export interface CatalogWithLists {
  lists?: CatalogListGroup[];
  models?: Record<string, ModelFacts>;
  nam?: string[];
  inputs?: unknown[];
  outputs?: unknown[];
}

export interface PickSpace {
  left: number;
  budget: number;
}

export interface EndpointChoice {
  route: number;
  name: string;
  full: string;
}

export interface InspectorServiceDeps {
  server: ServerSnapshot;
  setInspector: (inspector: InspectorModel | null) => void;
  ask: (name: string, value?: unknown) => void;
  toast: (text: string) => void;
  blockFacts: BlockFactsService;
  chainService: ChainService;
  historyService: HistoryService;
  getLayout: () => string;
  getComing: () => boolean;
  render: () => void;
  now?: () => number;
}

export interface InspectorViewContext {
  server: ServerSnapshot;
  blockFacts: BlockFactsService;
  getLayout: () => string;
}
