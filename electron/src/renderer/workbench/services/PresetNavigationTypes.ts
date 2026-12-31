// Types and constants shared by the preset navigation service and its view-model builders.

import type { WorkbenchViewState } from "../../../domain/workbench/chain/layout";
import type { Block } from "../../../shared/types/preset";
import type { BlockFactsService } from "./BlockFactsService";
import type { HistoryService } from "./HistoryService";
import type { LevelsService } from "./LevelsService";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import type {
  LeaveModel,
  PresetBarModel,
  PresetDrawerModel,
  PresetListModel,
  PresetRenameModel,
  SnapshotRenameModel,
  SnapshotsModel,
  TransportModel,
} from "../models";
import type { PresetGridModel } from "../view-models";
import type { Tone3000Service } from "./Tone3000Service";

export interface PresetNavigationDeps {
  server: ServerSnapshot;
  setPresetBar: (presetBar: PresetBarModel | null) => void;
  setPresetRename: (presetRename: PresetRenameModel | null) => void;
  setPresetList: (presetList: PresetListModel | null) => void;
  setPresetListOpen: (open: boolean) => void;
  setPresetDrawer: (presetDrawer: PresetDrawerModel | null) => void;
  setPresetGrid: (presetGrid: PresetGridModel | null) => void;
  setSnapshots: (snapshots: SnapshotsModel | null) => void;
  setSnapshotRename: (snapshotRename: SnapshotRenameModel | null) => void;
  setTransport: (transport: TransportModel | null) => void;
  setLeave: (leave: LeaveModel | null) => void;
  ask: (name: string, value?: unknown) => void;
  toast: (text: string) => void;
  stickyNote: (text: string) => void;
  confirm: (message: string, okLabel?: string, withInput?: boolean | string) => Promise<unknown>;
  blockFacts: BlockFactsService;
  historyService: HistoryService;
  levelsService: LevelsService;
  toneService: Tone3000Service;
  getView: () => WorkbenchViewState;
  dispatchViewHeader: (full: string, sub: string) => void;
  miniRows: () => Array<{ dsp: number; blocks: Block[] }>;
  presetsSubtitle: () => string;
  syncTool: () => void;
  closeMenu: () => void;
  render: () => void;
  getEditAskedAt: () => number;
  presetButtonLeft: () => number;
  canExpandPresets: () => boolean;
  expandIcon: () => string;
  listenKeys: (handler: (event: { key: string; stopPropagation(): void }) => void) => () => void;
  now?: () => number;
}

export interface RenameState {
  index?: number;
  before: string;
  limit: number;
  preset: string;
}

export interface RenameAsked {
  key: string;
  setlist: number;
  number: number;
  name: string;
}

export interface SaveHeld {
  since: number;
  until: number;
  offAt: number;
  then: (() => void) | null;
  key: string;
  on: string;
}

export interface LeaveRequest {
  id: number;
  accept: (answer: string | null) => void;
}

export interface PresetRenameOutcome {
  setlist?: number;
  number?: number;
  name?: string;
  state?: string;
}

export const RENAME_WAIT_MS = 3000;
export const SAVE_WAIT_MS = 2000;
export const HOLD_LOOK_MS = 8000;
export const PRESET_RENAME_UNAVAILABLE =
  "This copy cannot rename a preset: HX Edit’s Presets list could not be reached. Nothing was kept.";
