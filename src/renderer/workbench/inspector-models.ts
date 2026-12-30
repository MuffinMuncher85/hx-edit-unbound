// Inspector and picker view models the Workbench page renders.

import type { Block } from "../../shared/types/preset";
import type { FormatCatalog } from "../shared/controls/format";
import type { ParamShape } from "../shared/controls/useParamDrag";

export type InspectorAsk = (name: string, value?: unknown) => void;
export type InspectorParam = ParamShape;

export interface InspectorCapture {
  slot?: number;
  name?: string;
  icon?: string;
  gear?: string;
  urls?: string[];
  [key: string]: unknown;
}

export interface InspectorModelFacts {
  name?: string;
  category?: string;
  pictures?: string[];
  tint?: number[];
  params?: InspectorParam[];
  bypass?: boolean;
  [key: string]: unknown;
}

export interface InspectorCatalog extends FormatCatalog {
  models?: Record<string, InspectorModelFacts>;
  nam?: string[];
  inputs?: string[];
  outputs?: string[];
  ledColors?: string[];
  [key: string]: unknown;
}

export interface InspectorAssignControl {
  controller?: number;
  cc?: number;
  min?: number;
  max?: number;
  [key: string]: unknown;
}

export interface InspectorAssignFootswitch {
  index?: number;
  color?: number;
  label?: string;
  momentary?: boolean;
  cc?: number;
  [key: string]: unknown;
}

export interface InspectorAssignSnapshot {
  on?: unknown;
  values: Record<string, unknown>;
  [key: string]: unknown;
}

export interface InspectorAssign {
  footswitch?: InspectorAssignFootswitch;
  controls: Record<string, InspectorAssignControl>;
  snapshots: InspectorAssignSnapshot[];
  [key: string]: unknown;
}

export interface InspectorIr {
  slot: number;
  name?: string;
  [key: string]: unknown;
}

export interface InspectorState {
  blocks: Block[];
  selected?: { dsp: number; id: string } | null;
  values?: Record<string, number>;
  preset?: { setlist: number; number: number; name?: string } | null;
  snapshots?: string[];
  snapshot?: number;
  undoAt?: number;
  undoSize?: number;
  looking?: Record<string, unknown> | null;
  tempo?: number;
  assign?: InspectorAssign | null;
  irs?: InspectorIr[];
  captures?: InspectorCapture[];
  versionCaptures?: InspectorCapture[];
  [key: string]: unknown;
}

export interface InspectorTaken {
  slot?: number;
  name?: string;
  gear?: string;
  icon?: string;
  kind: string;
  urls: string[];
}

export interface InspectorSplitType {
  label: string;
  symbol: string;
  on: boolean;
}

export interface InspectorRoute {
  label: string;
  hint: string;
}

export interface InspectorBlockView {
  block: Block;
  name: string;
  status: string;
  pictures: string[];
  tint: number[];
  kind: string;
  isChain: boolean;
  isEnd: boolean;
  isNam: boolean;
  isSplit: boolean;
  isJoin: boolean;
  bypass: boolean;
  enabled: boolean;
  engine?: string;
  taken: InspectorTaken | null;
  costShare: number | null;
  dspShare: number | null;
  route: InspectorRoute | null;
  splitTypes: InspectorSplitType[] | null;
  isPlace: boolean;
  lane?: number;
  place?: number;
}

export interface InspectorAdding {
  name?: string;
  pics?: string[];
  dsp?: number;
  lane?: number;
  place?: number;
}

export interface InspectorPickItem {
  symbol?: string;
  stereo?: boolean;
  capture?: InspectorCapture;
}

export interface InspectorPickerChoice {
  pics: string[];
  tintOf: number[];
  name: string;
  mark: string;
  inUse: boolean;
  full: boolean;
  words: string;
  share: string;
  why: string;
  item: InspectorPickItem;
  key: string;
  selected: boolean;
}

export interface InspectorPickerCategory {
  name: string;
  tint: string;
  on: boolean;
}

export interface InspectorPickerTab {
  value: string;
  label: string;
  count: number;
  on: boolean;
}

export type InspectorPickerEntry = { heading: string } | { note: string } | { choice: InspectorPickerChoice };

export interface InspectorPickerSpace {
  left: number;
  budget: number;
}

export interface InspectorPickerModel {
  block: InspectorBlockView;
  space: InspectorPickerSpace | null;
  categories: InspectorPickerCategory[];
  captureCount: number;
  captured: boolean;
  tabs: InspectorPickerTab[];
  query: string;
  pickedKind: string;
  pickedTab: string;
  items: InspectorPickerEntry[];
  lined: InspectorPickerChoice | null;
  replaced: { was: string } | null;
  canRemove: boolean;
  searchPlaceholder: string;
}

export interface InspectorEndpointChoice {
  route: number;
  name: string;
  full: string;
  on: boolean;
  selected: boolean;
}

export interface InspectorEndpointModel {
  block: InspectorBlockView;
  input: boolean;
  side: string;
  choices: InspectorEndpointChoice[];
  lined: InspectorEndpointChoice | null;
  replaced: { was: string } | null;
}

export interface InspectorModel {
  mode: string;
  layout: string;
  panelTab: string;
  block: Block | null;
  realBlock: Block | null;
  view: InspectorBlockView | null;
  coming: boolean;
  adding: InspectorAdding | null;
  picker: InspectorPickerModel | null;
  endpoint: InspectorEndpointModel | null;
  state: InspectorState | null;
  catalog: InspectorCatalog | null;
  dsp?: Record<string, unknown> | null;
  costs?: Record<string, number>;
}
