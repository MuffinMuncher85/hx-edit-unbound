// Public action and engine contracts for the Workbench facade.

import type { PickHold } from '../../domain/workbench/chain/selection';
import type { SelectionRef } from '../../domain/workbench/chain/selection';
import type { ServerMessage } from '../../shared/protocol/messages';
import type { Block } from '../../shared/types/preset';
import type { ServerSnapshot } from './services/ServerSnapshotStore';
import type { LibraryRow } from './services/LibraryService';

export type ConfirmFn = (message: string, okLabel?: string, withInput?: boolean | string) => Promise<unknown>;
export type DispatchFn = (action: unknown) => void;

export interface DrawerLiftEvent {
  button: number;
  ctrlKey: boolean;
  clientX: number;
  clientY: number;
}

export interface WorkbenchActions {
  setView(action: string, name?: string): void;
  snapshot(index: number): void;
  snapGroup(group: number): void;
  publishMini(): void;
  beginSnapshotRename(index: number): void;
  finishSnapshotRename(value: string): void;
  cancelSnapshotRename(): void;
  presetPrev(): void;
  presetNext(): void;
  togglePresetList(): void;
  beginPresetRename(): void;
  finishPresetRename(value: string): void;
  cancelPresetRename(): void;
  choosePreset(index: number): void;
  lookAtSetlist(index: number): void;
  retrySetlist(setlist: unknown): void;
  toggleMenu(): void;
  menuLayout(name: string): void;
  menuItem(id: string): void;
  undo(): void;
  redo(): void;
  toFocus(): void;
  gridQuery(text: string): void;
  gridHideBlank(): void;
  gridPreset(number: number): void;
  gridPin(number: number): void;
  gridMini(dsp: number, id: string): void;
  gridSave(): void;
  gridCurrentPin(): void;
  gridExport(what: unknown): void;
  presetDrawerQuery(text: string): void;
  presetDrawerChoose(index: number): void;
  presetDrawerLookAt(index: number): void;
  presetDrawerExpand(): void;
  presetDrawerRetry(setlist: unknown): void;
  drawerQuery(text: string): void;
  drawerChip(group: string): void;
  drawerLift(which: string, capture: LibraryRow, event: DrawerLiftEvent): void;
  drawerManage(): void;
  importDrop(which: string, files: File[]): void;
  drawerDelete(which: string, item: LibraryRow): void;
  floorAsk(doing: string, more?: Record<string, unknown>): void;
  lookScope(scope: string): void;
  lookPart(part: string): void;
  lookKind(kind: string): void;
  lookFind(text: string): void;
  lookDo(op: Record<string, unknown>): void;
  levelPref(key: string, value: unknown): void;
  levelCustom(text: string): void;
  levelRange(which: string, value: string): void;
  levelScope(value: string): void;
  levelScan(): void;
  levelCancel(): void;
  levelApply(): void;
  levelUndo(): void;
  levelRecordCurrent(): void;
  levelRemoveGuitar(): void;
  levelOffset(key: string, value: number): void;
  levelOffsetStep(key: string, delta: number): void;
  levelSkip(preset: number): void;
  savePreset(): void;
  toggleTuner(): void;
  exportPreset(): void;
  toneRetry(): void;
  libAsk(name: string, value: unknown): void;
  libSet(patch: Record<string, unknown> | null | undefined): void;
  libToggleCheck(slot: number): void;
  libClear(slots: Iterable<number> | null | undefined): unknown;
  libShowCapture(id: string | null | undefined): void;
  libPicture(row: LibraryRow): void;
  inspectorTab(name: string): void;
  inspectorOpenPicker(tab: string): void;
  inspectorOpenEndpoint(): void;
  inspectorClose(): void;
  inspectorPick(item: unknown, how?: string): void;
  inspectorPickFilter(patch: Record<string, unknown> | null | undefined): void;
  inspectorEndpoint(choice: unknown, how?: string): void;
  inspectorEndpointChoose(route: number): void;
  inspectorRemove(block: Block): void;
  inspectorSetParam(block: Block, key: string, value: unknown, phase?: string): void;
  inspectorAsk(name: string, value: unknown): void;
  chainSelect(block: Block): void;
  chainPlace(dsp: number, lane: number, place: number): void;
  chainMove(block: Block, target: { dsp: number; lane: number; place: number }): void;
  chainMoveNode(dsp: number, id: string, place: number): void;
  chainScene(): void;
  chainToggleScenePin(): void;
  chainBackTone(): void;
  miniSelect(block: Block): void;
  leaveAnswer(answer: string | null): void;
  setOverlayOpen(open: boolean): void;
}

export interface WorkbenchEngineBridge {
  ask(name: string, value?: unknown): void;
  setReceiver(receiver: (message: ServerMessage) => void): () => void;
}

export interface WorkbenchFacadeOptions {
  bridge: WorkbenchEngineBridge;
  onMessage: ((message: ServerMessage) => void) | null;
  dispatch: DispatchFn | null;
  confirm: ConfirmFn | null;
  actions: WorkbenchActions | null;
  server: ServerSnapshot;
}

export interface WorkbenchPickState {
  localPick: PickHold | null;
  hxSelected: SelectionRef | null;
  hxShown: { selected?: SelectionRef | null; values?: Record<string, unknown>; assign?: unknown } | null;
}
