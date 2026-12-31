// Wires the page's DOM-facing action callbacks to the extracted Workbench services.

import type { Block } from "../../shared/types/preset";
import type { WorkbenchApi } from "../../shared/ipc/preload-api";
import type { ServerSnapshot } from "./services/ServerSnapshotStore";
import type { DrawerKind, LayoutViewService } from "./services/LayoutViewService";
import type { PresetNavigationService } from "./services/PresetNavigationService";
import type { InspectorService } from "./services/InspectorService";
import type { HistoryService } from "./services/HistoryService";
import type { LibraryRow, LibraryService } from "./services/LibraryService";
import type { LevelsService } from "./services/LevelsService";
import type { FloorLookService } from "./services/FloorLookService";
import type { ChainService } from "./services/ChainService";
import type { DrawerLiftEvent, WorkbenchActions } from "./WorkbenchFacadeTypes";
import type { WorkbenchStoreApi } from "./store/types";
import { beginDropBatch, failPendingDrops, settleDropMessages } from "./DropTransferView";

export interface WorkbenchActionBindingDeps {
  actions: WorkbenchActions;
  server: ServerSnapshot;
  host: WorkbenchApi | undefined;
  store: WorkbenchStoreApi;
  ask: (name: string, value?: unknown) => void;
  toast: (words: unknown) => void;
  pickBlock: (block: Block, added?: boolean) => void;
  setValue: (block: Block, key: string, value: unknown, phase: string) => void;
  liftLibrary: (event: DrawerLiftEvent, which: string, kind: DrawerKind | undefined, capture: LibraryRow) => void;
  layoutService: LayoutViewService;
  presetService: PresetNavigationService;
  inspectorService: InspectorService;
  historyService: HistoryService;
  libraryService: LibraryService;
  levelsService: LevelsService;
  lookService: FloorLookService;
  chainService: ChainService;
}

/** Binds the workbench actions. */
export function bindWorkbenchActions(deps: WorkbenchActionBindingDeps): void {
  const {
    actions,
    server,
    host,
    store,
    ask,
    toast,
    pickBlock,
    setValue,
    liftLibrary,
    layoutService,
    presetService,
    inspectorService,
    historyService,
    libraryService,
    levelsService,
    lookService,
    chainService,
  } = deps;
  actions.setView = (...args) => layoutService.setView(...args);
  actions.snapshot = (index) => presetService.snapshot(index);
  actions.snapGroup = (group) => presetService.setSnapGroup(group);
  actions.publishMini = () => layoutService.publishMini();
  actions.beginSnapshotRename = (index) => presetService.beginSnapshotRename(index);
  actions.finishSnapshotRename = (value) => presetService.finishSnapshotRename(value, true);
  actions.cancelSnapshotRename = () => presetService.finishSnapshotRename("", false);
  actions.presetPrev = () => {
    presetService.closePresets();
    presetService.loadPreset("previous");
  };
  actions.presetNext = () => {
    presetService.closePresets();
    presetService.loadPreset("next");
  };
  actions.togglePresetList = () => {
    if (!presetService.isPresetRenaming())
      presetService.presetListOpen ? presetService.closePresets() : presetService.openPresets();
  };
  actions.beginPresetRename = () => presetService.beginPresetRename();
  actions.finishPresetRename = (value) => presetService.finishPresetRename(value, true);
  actions.cancelPresetRename = () => presetService.finishPresetRename("", false);
  actions.choosePreset = (index) => {
    const target = presetService.presetTarget(index);
    presetService.closePresets(typeof target === "object");
    if (index !== presetService.presetListAt()) presetService.loadPreset(target);
  };
  actions.lookAtSetlist = (index) => presetService.lookAtSetlist(index);
  actions.retrySetlist = (setlist) => ask("setlist", { setlist });
  actions.toggleMenu = () => layoutService.toggleMenu();
  actions.menuLayout = (name) => {
    layoutService.closeMenu();
    if (name === "classic") ask("menu", "classic");
    else if (name !== layoutService.layout) layoutService.setLayout(name, true);
  };
  actions.menuItem = (id) => {
    layoutService.closeMenu();
    if (id === "menuBar") ask("menuBar", !server.options.menuBar);
    else if (id === "realNames") ask("menu", "realNames");
    else if (id === "toneKey") ask("menu", "toneKey");
    else if (id === "checkSlots") ask("menu", "checkSlots");
  };
  actions.undo = () => historyService.undo("undo");
  actions.redo = () => historyService.undo("redo");
  actions.toFocus = () => ask("menu", "focus");
  actions.gridQuery = (text) => presetService.setGridQuery(text);
  actions.gridHideBlank = () => presetService.toggleHideBlank();
  actions.gridPreset = (number) => {
    if (number !== presetService.presetListAt()) presetService.loadPreset(presetService.presetTarget(number));
  };
  actions.gridPin = (number) => presetService.togglePin(number);
  actions.gridMini = (dsp, id) => {
    const block = server.state && server.state.blocks.find((b) => b.dsp === dsp && b.id === id);
    if (block) {
      layoutService.setView("goto");
      pickBlock(block);
    }
  };
  actions.gridSave = () => presetService.confirmSavePreset();
  actions.gridCurrentPin = () => presetService.toggleCurrentPin();
  actions.gridExport = (what) => ask("export", what);
  actions.presetDrawerQuery = (text) => presetService.setPresetDrawerQuery(text);
  actions.presetDrawerChoose = (index) => {
    if (index !== presetService.presetListAt()) presetService.loadPreset(presetService.presetTarget(index));
  };
  actions.presetDrawerLookAt = (index) => presetService.lookAtSetlist(index);
  actions.presetDrawerExpand = () => layoutService.setView("expand", "presets");
  actions.presetDrawerRetry = (setlist) => ask("setlist", { setlist });
  actions.drawerQuery = (text) => layoutService.setDrawerQuery(text);
  actions.drawerChip = (group) => layoutService.toggleDrawerChip(group);
  actions.drawerLift = (which, capture, event) => liftLibrary(event, which, layoutService.drawerKind(which), capture);
  actions.drawerManage = () => layoutService.setView("open", "library");
  let importingDrops = false;
  actions.importDrop = (which, files) => {
    if (!files || !files.length) return;
    if (!host || typeof host.importDrop !== "function") {
      toast("Dropping files needs the desktop app.");
      return;
    }
    if (importingDrops) {
      toast("The dropped files are still being added.");
      return;
    }
    importingDrops = true;
    const drawer = which === "irs" ? "irs" : "captures";
    beginDropBatch(store, drawer, files);
    Promise.resolve(host.importDrop(which, files))
      .then((messages) => settleDropMessages(store, messages))
      .catch((error) => {
        failPendingDrops(store, drawer, error.message);
        toast("The dropped files could not be imported: " + error.message);
      })
      .finally(() => {
        importingDrops = false;
      });
  };
  actions.drawerDelete = (which, item) => {
    if (!["captures", "irs"].includes(which) || !item || !Number.isInteger(item.slot)) return;
    if (which === "captures" && item.storage === "store" && typeof item.storeIdentity === "string") {
      ask("levels", {
        do: "storeRemove",
        arg: item.slot,
        key: item.storeIdentity,
        version: item.variant,
        ...(typeof item.storeAmpId === "string" ? { ampId: item.storeAmpId } : {}),
        ...(typeof item.id === "string" ? { id: item.id } : {}),
        name: item.name,
      });
      return;
    }
    ask("clear", { slots: [item.slot] });
  };
  actions.floorAsk = (doing, more) => ask("floor", { do: doing, ...(more || {}) });
  actions.lookScope = (scope) => lookService.setScope(scope);
  actions.lookPart = (part) => lookService.setPart(part);
  actions.lookKind = (kind) => lookService.setKind(kind);
  actions.lookFind = (text) => lookService.setFind(text);
  actions.lookDo = (op) =>
    lookService.do(op as { kind: string; scope?: string; name?: string | null; category?: string; id?: string | null });
  actions.levelPref = (key, value) => levelsService.setPref(key, value);
  actions.levelCustom = (text) => levelsService.setCustom(text);
  actions.levelRange = (which, value) => levelsService.setRange(which, value);
  actions.levelScope = (value) => levelsService.setScope(value);
  actions.levelScan = () => levelsService.scan();
  actions.levelCancel = () => levelsService.cancel();
  actions.levelApply = () => levelsService.apply();
  actions.levelUndo = () => levelsService.undoLast();
  actions.levelRecordCurrent = () => levelsService.recordCurrent();
  actions.levelRemoveGuitar = () => levelsService.removeGuitar();
  actions.levelOffset = (key, value) => levelsService.setOffsetFor(key, value);
  actions.levelOffsetStep = (key, delta) => levelsService.stepOffset(key, delta);
  actions.levelSkip = (preset) => levelsService.toggleSkip(preset);
  actions.savePreset = () => presetService.confirmSavePreset();
  actions.toggleTuner = () => store.getState().toggleTuner();
  actions.exportPreset = () => {
    if (host && typeof host.exportPreset === "function") host.exportPreset();
    else toast("Exporting the preset needs the desktop app.");
  };
  actions.toneRetry = () => layoutService.retryTone();
  actions.libAsk = (name, value) => ask(name, value);
  actions.libSet = (patch) => libraryService.setFilter(patch as Parameters<LibraryService["setFilter"]>[0]);
  actions.libSelectCapture = (id, modifiers, visibleIds) => libraryService.selectCapture(id, modifiers, visibleIds);
  actions.libSelectAllCaptures = () => libraryService.selectAllCaptures();
  actions.libRemoveCaptures = (ids) => libraryService.removeCaptures(ids);
  actions.libPlaceCaptures = (ids) => libraryService.placeCaptures(ids);
  actions.libToggleCheck = (slot) => libraryService.toggleCheck(slot);
  actions.libClear = (slots) => libraryService.clear(slots);
  actions.libShowCapture = (id) => libraryService.showCapture(id);
  actions.libPicture = (row) => libraryService.picture(row);
  actions.inspectorTab = (name) => inspectorService.setPanelTab(name);
  actions.inspectorOpenPicker = (tab) => inspectorService.openPicker(tab);
  actions.inspectorOpenEndpoint = () => inspectorService.openEndpointPicker();
  actions.inspectorClose = () => inspectorService.closePicker();
  actions.inspectorPick = (item, how) => inspectorService.pick(item, how);
  actions.inspectorPickFilter = (patch) =>
    inspectorService.setPickFilter(patch as Parameters<InspectorService["setPickFilter"]>[0]);
  actions.inspectorEndpoint = (choice, how) => inspectorService.endpoint(choice, how);
  actions.inspectorEndpointChoose = (route) => inspectorService.chooseEndpoint(route);
  actions.inspectorRemove = (block) => inspectorService.removeBlock(block);
  actions.inspectorSetParam = (block, key, value, phase) => {
    if (block) setValue(block, key, value, phase || "single");
  };
  actions.inspectorAsk = (name, value) => ask(name, value);
  actions.chainSelect = (block) => {
    if (block) pickBlock(block);
  };
  actions.chainPlace = (dsp, lane, place) => inspectorService.openPlacePicker(dsp, lane, place);
  actions.chainMove = (block, target) => {
    if (!block || !target) return;
    chainService.ask("move", {
      dsp: block.dsp,
      id: block.id,
      lane: target.lane,
      place: target.place,
      ...(target.dsp !== block.dsp ? { to: target.dsp } : {}),
    });
  };
  actions.chainMoveNode = (dsp, id, place) => chainService.ask("moveSplit", { dsp, id, place });
  actions.chainScene = () => layoutService.setView("open", "look");
  actions.chainToggleScenePin = () => layoutService.toggleScenePin();
  actions.chainBackTone = () => layoutService.chainBackTone();
  actions.miniSelect = (block) => {
    layoutService.setView("goto");
    pickBlock(block);
  };
  actions.leaveAnswer = (answer) => presetService.leaveAnswer(answer);
  actions.setOverlayOpen = (open) => layoutService.setOverlayOpen(open);
}
