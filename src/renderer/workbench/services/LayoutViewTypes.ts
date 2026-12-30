// Types shared by the layout view service and its view-model builders.

import type { Block } from "../../../shared/types/preset";
import type { LibraryRow } from "./LibraryService";
import type { BlockFactsService } from "./BlockFactsService";
import type { ChainService } from "./ChainService";
import type { InspectorService } from "./InspectorService";
import type { LevelsService } from "./LevelsService";
import type { FloorLookService } from "./FloorLookService";
import type { Tone3000Service } from "./Tone3000Service";
import type { PresetNavigationService } from "./PresetNavigationService";
import type { LibraryService } from "./LibraryService";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import type {
  AppMenuModel,
  DrawerModel,
  MiniRowModel,
  RailModel,
  StageModel,
  ToolCardModel,
  ViewFrame,
  ViewHeaderModel,
} from "../models";

export interface LayoutViewDeps {
  server: ServerSnapshot;
  setView: (view: ViewFrame | null) => void;
  setRail: (rail: RailModel | null) => void;
  setDrawer: (drawer: DrawerModel | null) => void;
  setStage: (stage: StageModel | null) => void;
  setAppMenu: (menu: AppMenuModel | null) => void;
  setViewHeader: (header: ViewHeaderModel | null) => void;
  setMini: (mini: MiniRowModel[] | null) => void;
  setTool: (tool: ToolCardModel | null) => void;
  setToneOpenError: (text: string | null) => void;
  setScenePinned: (pinned: boolean) => void;
  clearToneTray: () => void;
  ask: (name: string, value?: unknown) => void;
  demo: boolean;
  blockFacts: BlockFactsService;
  chainService: ChainService;
  inspectorService: InspectorService;
  levelsService: LevelsService;
  lookService: FloorLookService;
  toneService: Tone3000Service;
  presetService: PresetNavigationService;
  libraryService: LibraryService;
  measureBoard: () => { clientWidth: number; clientHeight: number };
  frameRect: () => { x: number; y: number; w: number; h: number };
  pixelRatio: () => number;
}

export interface LayoutSize {
  YA: number;
  YB: number;
  TILE_H: number;
  TILE_TOP: number;
  TILE_W: number;
  TAG: number;
}

export interface DrawerKind {
  title: string;
  rail: string;
  icon: string;
  search: string;
  tint: number[];
  tile: string;
  drag: string;
  hint: string;
  foot: string;
  empty: string;
  none: string;
  dropHint: string;
  items: () => LibraryRow[];
  model: () => string;
  fits: (block: Block) => boolean;
  words: (item: LibraryRow) => [string, string];
  kinds: boolean;
  swap: (block: Block, item: LibraryRow) => void;
  add: (place: { dsp: number; lane: number; place: number }, item: LibraryRow) => void;
  select: string;
}

export interface ThingInfo {
  title: string;
  sub: string;
  icon: string;
  half?: string;
  hint?: string;
  shrink?: string;
  ready?: boolean;
}

export interface PendingTool {
  half?: string;
  title: string;
  line?: string;
  hint?: string;
  icon: string;
  canExpand: boolean;
  demo: boolean;
  look: Record<string, unknown> | null;
}
