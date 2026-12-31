// Typed chain-board view models published by the Workbench facade.

import type { InspectorBlockView } from "./models";

export interface BoardTile extends InspectorBlockView {
  gear?: string[] | null;
  note?: string;
  gaps?: number[];
}

export interface BoardNode extends BoardTile {
  note: string;
  gaps: number[];
}

export interface BoardEndpoint {
  name: string;
  view: BoardTile;
}

export interface BoardPath {
  dsp: number;
  from: number | null;
  to: number | null;
  a: Array<BoardTile | null>;
  b: Array<BoardTile | null> | null;
  input: BoardEndpoint | null;
  output: BoardEndpoint | null;
  inputB: BoardEndpoint | null;
  outputB: BoardEndpoint | null;
  split: BoardNode | null;
  join: BoardNode | null;
  [key: string]: unknown;
}

export interface BoardMeter {
  share: number;
  level?: string;
}

export interface BoardPreview {
  tone: string;
  blockName?: string;
  blockDsp?: number | null;
  trial?: unknown;
  kept?: boolean;
  free?: number[];
  blockKey?: string | null;
}

export interface BoardStage {
  name?: string;
  pinned?: boolean;
}

export interface BoardModel {
  layout: string;
  width: number;
  sizes: { YA: number; YB: number; TILE_H: number; TILE_TOP: number; TILE_W: number; TAG: number };
  nowKey: string | null;
  preview: BoardPreview | null;
  stage: BoardStage | null;
  dsp: Array<BoardMeter | null | undefined>;
  pickingPlace: { dsp?: number; lane?: number; place?: number } | null;
  paths: BoardPath[];
  [key: string]: unknown;
}
