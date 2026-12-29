// The Workbench facade: wires the pure domain logic and OOP services into the React page. It is the only place in
// the renderer that talks to the preload host's actions and turns the server's messages into service calls.

import { WORKBENCH_PICK_HOLD_MS, sameBlock, workbenchPick, workbenchSetlistName } from "../../domain/workbench";
import type { Block } from "../../shared/types/preset";
import type { ServerMessage } from "../../shared/protocol/messages";
import { createParamTools } from "../shared/controls/useParamDrag";
import type { ParamShape } from "../shared/controls/useParamDrag";
import { tabDot } from "../floor_packs/index";
import { BlockFactsService } from "./services/BlockFactsService";
import { ChainService } from "./services/ChainService";
import type { ChainPicking } from "./services/ChainService";
import { FloorLookService } from "./services/FloorLookService";
import { HistoryService } from "./services/HistoryService";
import { InspectorService } from "./services/InspectorService";
import { LevelsService } from "./services/LevelsService";
import { LibraryService, type LibraryRow } from "./services/LibraryService";
import { LayoutViewService } from "./services/LayoutViewService";
import type { DrawerKind } from "./services/LayoutViewService";
import { PresetNavigationService } from "./services/PresetNavigationService";
import type { ServerSnapshot } from "./services/ServerSnapshotStore";
import { Tone3000Service } from "./services/Tone3000Service";
import { bindWorkbenchActions } from "./WorkbenchActionBindings";
import { createWorkbenchReceiver } from "./WorkbenchMessages";
import { liftLibrary as liftLibraryHelper } from "./WorkbenchLibraryDrag";
import { createNoticeSenders } from "./WorkbenchNotices";
import type {
  ConfirmFn,
  DispatchFn,
  DrawerLiftEvent,
  WorkbenchActions,
  WorkbenchEngineBridge,
  WorkbenchFacadeOptions,
  WorkbenchPickState,
} from "./WorkbenchFacadeTypes";

export type {
  DrawerLiftEvent,
  WorkbenchActions,
  WorkbenchEngineBridge,
  WorkbenchFacadeOptions,
} from "./WorkbenchFacadeTypes";

export class WorkbenchFacade {
  constructor(private readonly options: WorkbenchFacadeOptions) {}

  start(): void {
    startWorkbenchEngine(
      this.options.bridge,
      this.options.onMessage,
      this.options.dispatch,
      this.options.confirm,
      this.options.actions,
      this.options.server,
    );
  }
}

export function startWorkbenchEngine(
  bridge: WorkbenchEngineBridge,
  onMessage: ((message: ServerMessage) => void) | null,
  dispatch: DispatchFn | null,
  confirm: ConfirmFn | null,
  actions: WorkbenchActions | null,
  server: ServerSnapshot,
): void {
  "use strict";
  const $ = (id: string): HTMLElement | null => document.getElementById(id);
  const host = window.hxWebview;
  const HX_BOOT = window.__HX_BOOT__ || { demo: false, live: false };
  const modeWord = (floor: string, demo: string): string => (HX_BOOT.demo ? demo : floor);
  const setlistOf = (): number | null =>
    server.state && server.state.preset && Number.isInteger(server.state.preset.setlist)
      ? server.state.preset.setlist
      : null;
  const setlistNames = (): string[] => {
    const setlists = server.state?.setlists as { names?: unknown } | undefined;
    return setlists && Array.isArray(setlists.names) ? (setlists.names as string[]) : [];
  };
  const setlistName = (index: number | null | undefined): string => workbenchSetlistName(setlistNames(), index);
  const number3 = (n: number): string => String(n).padStart(3, "0");
  const blockFacts: BlockFactsService = new BlockFactsService(server);
  const lookService: FloorLookService = new FloorLookService({
    server,
    view: () => layoutService.view,
    dispatch: (action) => dispatch?.(action),
    dispatchTool: (half) => layoutService.dispatchTool(half),
    blockFacts,
    ask: (name, value) => ask(name, value),
    setlistOf: () => setlistOf(),
    number3: (value) => number3(value),
    modeWord: (floor, demo) => modeWord(floor, demo),
    tabDot: (floor) => tabDot(floor),
  });
  const toneService: Tone3000Service = new Tone3000Service({
    server,
    dispatch: (action) => dispatch?.(action),
    view: () => layoutService.view,
    demo: !!HX_BOOT.demo,
    blockFacts,
    ask: (name, value) => ask(name, value),
    toolShown: () => layoutService.toolShownName,
    toolPopped: () => layoutService.tonePopped,
  });
  const chainService: ChainService = new ChainService({
    server,
    dispatch: (action) => dispatch?.(action),
    ask: (name, value) => ask(name, value),
    blockFacts,
    tone3000: toneService,
    getLayout: () => layoutService.layout,
    getPicking: () => (inspectorService.picking || null) as ChainPicking | null,
    getBlockView: (block) => inspectorService.blockView(block),
    getShown: (param, value) => shown(param, value),
    measureBoard: (sizes) => {
      const board = $("board");
      if (!board) return null;
      const style = getComputedStyle(board);
      return Math.max(
        800,
        board.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - sizes.TAG,
      );
    },
    stage: {
      sizes: (paths) => layoutService.stageSizes(paths),
      pictures: (block) => layoutService.stagePictures(block),
      gearClass: (block) => layoutService.gearClass(block),
      sceneName: () => (server.state ? lookService.sceneName(layoutService.stageScene()) : ""),
      pinned: () => layoutService.scenePinned(),
      key: () => layoutService.stageKey(),
    },
  });
  const historyService: HistoryService = new HistoryService({
    server,
    ask: (name, value) => ask(name, value),
    render: () => render(),
    clearHeld: () => held.clear(),
    clearSnapHeld: () => inspectorService.snapHeld.clear(),
    onUndoApplied: () => {
      inspectorService.clearAfterUndo();
      chainService.invalidate();
    },
  });
  const inspectorService: InspectorService = new InspectorService({
    server,
    dispatch: (action) => dispatch?.(action),
    ask: (name, value) => ask(name, value),
    toast: (words) => toast(words),
    blockFacts,
    chainService,
    historyService,
    getLayout: () => layoutService.layout,
    getComing: () => !!pick.localPick,
    render: () => render(),
  });
  const levelsService: LevelsService = new LevelsService({
    server,
    view: () => layoutService.view,
    dispatch: (action) => dispatch?.(action),
    ask: (name, value) => ask(name, value),
    confirm: (message, ok, withInput) => confirmBox(message, ok, withInput),
    toast: (words) => toast(words),
    setView: (action, name) => layoutService.setView(action, name),
    number3: (value) => number3(value),
    setlistName: (index) => setlistName(index),
    libraryRefresh: () => libraryService.publish(),
  });
  const libraryService: LibraryService = new LibraryService({
    server,
    dispatch: (action) => dispatch?.(action),
    ask: (name, value) => ask(name, value),
    toast: (words) => toast(words),
    blockFacts,
    chainService,
    levelsService,
    getView: () => layoutService.view,
    demo: () => !!HX_BOOT.demo,
    dispatchViewHeader: (full, sub) => layoutService.dispatchViewHeader(full, sub),
    subtitle: () => layoutService.thingSub("library"),
    irIcon: () => layoutService.railIcon("ir"),
    setlistOf: () => setlistOf(),
  });
  const presetService: PresetNavigationService = new PresetNavigationService({
    server,
    dispatch: (action) => dispatch?.(action),
    ask: (name, value) => ask(name, value),
    toast: (words) => toast(words),
    stickyNote: (words) => stickyNote(words),
    confirm: (message, ok, withInput) => confirmBox(message, ok, withInput),
    blockFacts,
    historyService,
    levelsService,
    toneService,
    getView: () => layoutService.view,
    dispatchViewHeader: (full, sub) => layoutService.dispatchViewHeader(full, sub),
    miniRows: () => layoutService.miniRows(),
    presetsSubtitle: () => layoutService.thingSub("presets"),
    syncTool: () => layoutService.syncTool(),
    closeMenu: () => layoutService.closeMenu(),
    render: () => render(),
    getEditAskedAt: () => editAskedAt,
    presetButtonLeft: () => $("presetButton")?.offsetLeft ?? 0,
    canExpandPresets: () => layoutService.canExpand("presets"),
    expandIcon: () => layoutService.icon("expand"),
    listenKeys: (handler) => {
      addEventListener("keydown", handler, true);
      return () => removeEventListener("keydown", handler, true);
    },
  });
  const layoutService: LayoutViewService = new LayoutViewService({
    server,
    dispatch: (action) => dispatch?.(action),
    ask: (name, value) => ask(name, value),
    demo: !!HX_BOOT.demo,
    blockFacts,
    chainService,
    inspectorService,
    levelsService,
    lookService,
    toneService,
    presetService,
    libraryService,
    measureBoard: () => {
      const board = $("board");
      return { clientWidth: board ? board.clientWidth : 1200, clientHeight: board ? board.clientHeight : 500 };
    },
    frameRect: () => {
      const body = layoutService.view.full ? $("vbody")?.querySelector(".t3web") || $("vbody") : $("toolBody");
      const rect = body ? body.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
      const ratio = window.devicePixelRatio || 1;
      return {
        x: Math.round(rect.left * ratio),
        y: Math.round(rect.top * ratio),
        w: Math.round(rect.width * ratio),
        h: Math.round(rect.height * ratio),
      };
    },
    pixelRatio: () => window.devicePixelRatio || 1,
  });
  if (actions) {
    bindWorkbenchActions({
      actions,
      server,
      host,
      dispatch,
      ask: (name, value) => ask(name, value),
      toast: (words) => toast(words),
      pickBlock,
      setValue: (block, key, value, phase) => setValue(block, key, value, phase),
      liftLibrary,
      layoutService,
      presetService,
      inspectorService,
      historyService,
      libraryService,
      levelsService,
      lookService,
      chainService,
    });
  }
  const held = new Map<string, { value: unknown; until: number }>();
  const tools = createParamTools({
    getCatalog: () => server.catalog,
    getState: () => server.state,
    ask: (name: string, value?: unknown) => ask(name, value),
    slotLabel: (value: number) => blockFacts.slotLabel(value),
    held,
  });
  const { setValue } = tools;
  const shown = (param: unknown, value: unknown): string => tools.shown(param as ParamShape, value);
  // (the page's own changes to the loaded preset, for the unsaved mark: what HX Edit does by itself right after a load
  // is not one of them; see receive)
  const EDIT_ASKS = new Set([
    "set",
    "model",
    "capture",
    "add",
    "remove",
    "move",
    "moveSplit",
    "route",
    "endpoint",
    "assign",
    "snapValue",
    "splitType",
    "ir",
    "rename",
    "undo",
    "redo",
    "snapshot",
  ]);
  let editAskedAt = 0;
  const ask = (name: string, value?: unknown): void => {
    if (EDIT_ASKS.has(name)) editAskedAt = Date.now();
    if (name === "undo" || name === "redo") chainService.addFollow = null; // (an add undone before it showed: nothing to pick)
    bridge.ask(name, value);
  };
  const { stickyNote, toast } = createNoticeSenders(dispatch);

  // A block picked in the chain: HX Edit selects it (its own click on the chain); Levels in the lower half gives way to
  // the block's panel, Floor look stays. A "+" open for a new block ends, as its Cancel would (Nick, 2026-11-25: a
  // click on another block did nothing useful until Cancel), in every layout; another "+" moves the add there instead
  // (openPlacePicker).
  // The block is the picked one here at once (localPick, workbenchPicked): lit in the chain, its panel drawn from its
  // model, its controls dimmed until HX Edit's reading brings their values; HX Edit's own selection follows.
  const pick: WorkbenchPickState = { localPick: null, hxSelected: null, hxShown: null };
  let pickTimer: ReturnType<typeof setTimeout> | null = null;
  function pickBlock(block: Block, added?: boolean): void {
    // (added: the block just added, picked once HX Edit has it: its "Adding ..." card stays until it shows; settleAdding)
    const ipick = inspectorService.picking;
    if (ipick && ipick.empty && added && ipick.adding) inspectorService.noteAddedPick(block);
    else if (ipick && ipick.empty) inspectorService.clearEmptyPicker();
    if (
      server.state &&
      server.state.blocks.some((b) => sameBlock(b, block)) &&
      !sameBlock(server.state.selected, block)
    ) {
      if (!pick.localPick)
        pick.hxShown = { selected: server.state.selected, values: server.state.values, assign: server.state.assign };
      pick.localPick = workbenchPick(block, pick.localPick, pick.hxSelected, Date.now());
      server.state.selected = { dsp: block.dsp, id: block.id };
      server.state.values = {};
      server.state.assign = null;
      // (HX Edit never followed, and no reading came to say so: its own selection again, as it last read it)
      if (pickTimer) clearTimeout(pickTimer);
      pickTimer = setTimeout(() => {
        if (!pick.localPick || Date.now() <= pick.localPick.until || !server.state) return;
        pick.localPick = null;
        if (pick.hxShown) Object.assign(server.state, pick.hxShown);
        render();
      }, WORKBENCH_PICK_HOLD_MS + 100);
    }
    ask("select", { dsp: block.dsp, id: block.id });
    inspectorService.settleAdding();
    if (layoutService.view.half === "level" && !layoutService.view.full) layoutService.setView("select");
    else if (server.catalog && server.state && !layoutService.view.full) {
      if (layoutService.layout === "stage") {
        inspectorService.publish();
        chainService.publish();
      } else {
        chainService.publish();
        inspectorService.publish();
      }
    } else if (server.catalog && server.state && layoutService.view.full) layoutService.publishMini();
  }
  // ---- a question before something is done --------------------------------------------------------------------------
  // (resolves true, the typed text with withInput, or false)
  function confirmBox(words: string, ok?: string, withInput?: boolean | string): Promise<unknown> {
    if (typeof confirm === "function") return confirm(words, ok, withInput);
    return Promise.resolve(false);
  }

  function liftLibrary(event: DrawerLiftEvent, which: string, kind: DrawerKind | undefined, capture: LibraryRow): void {
    liftLibraryHelper(event, which, kind, capture, { libraryService, chainService, dispatch });
  }

  setInterval(() => {
    if (server.visible && server.state) presetService.tick();
  }, 1000);
  setInterval(() => {
    if (server.visible && host) ask("poll");
  }, 500);
  setInterval(() => presetService.holdSave(), 250);

  // ---- everything together -----------------------------------------------------------------------------------------
  // The steps made on this preset as the Workbench saw them (workbenchOwnSteps, workbenchRedo; a redo asked for here is
  // one): Undo and Redo's fallback where HX Edit's own answer cannot be read (workbenchUndoRedo).
  function render() {
    if (!server.catalog || !server.state) return;
    inspectorService.settleAdding(); // (an add's "Adding ..." card: ended once it is picked)
    historyService.update(server.state);
    presetService.drawBar();
    layoutService.drawRail();
    layoutService.drawDrawer();
    layoutService.syncStage();
    // (the stage's chain is sized to the room its dock leaves: the dock first)
    if (!layoutService.view.full) {
      if (layoutService.layout === "stage") {
        inspectorService.publish();
        chainService.publish();
      } else {
        chainService.publish();
        inspectorService.publish();
      }
    } else {
      layoutService.publishMini();
      if (layoutService.view.full === "presets") presetService.drawPresetGrid();
    }
    lookService.publish();
    levelsService.publish();
    libraryService.publish();
    toneService.refresh();
    // (Batch 3: nothing shows another setlist any more, the list under the name, the drawer and the view all closed or
    // back: HX Edit's list goes back to the loaded preset's setlist)
    presetService.letLookGo();
    presetService.settleLook(false);
  }
  const receive = createWorkbenchReceiver({
    server,
    onMessage,
    dispatch,
    chainService,
    inspectorService,
    historyService,
    layoutService,
    levelsService,
    lookService,
    toneService,
    libraryService,
    presetService,
    pick,
    pickBlock,
    toast,
    stickyNote,
    render,
  });
  bridge.setReceiver(receive);
  if (host && typeof host.onMenuAction === "function") {
    host.onMenuAction((action) => {
      if (action === "tuner") dispatch?.({ type: "tuner-toggle" });
      else if (action === "nextPreset") {
        presetService.closePresets();
        presetService.loadPreset("next");
      } else if (action === "reloadFloor") ask("reload");
    });
  }

  addEventListener("pointerdown", (e: PointerEvent) => {
    const target = e.target as Element | null;
    if (presetService.presetListOpen && !target?.closest("#presetList, #presetButton")) presetService.closePresets();
    if (layoutService.isMenuOpen && !target?.closest("#menu, #menuButton")) layoutService.closeMenu();
  });
  addEventListener("keydown", (e: KeyboardEvent) => {
    const target = e.target as Element | null;
    if ((e.key === "Delete" || e.key === "Backspace") && server.visible && !target?.closest("input")) {
      const block = blockFacts.current();
      if (block && blockFacts.isChain(block)) {
        e.preventDefault();
        inspectorService.removeBlock(block);
      }
      return;
    }
    if (e.key === "F2" && server.visible && !target?.closest("input, textarea")) {
      e.preventDefault();
      presetService.startRename("preset");
      return;
    }
    // (the click rule: Enter replaces with what is lined up)
    if (
      e.key === "Enter" &&
      server.visible &&
      inspectorService.hasLined() &&
      !presetService.isPresetRenaming() &&
      !target?.closest("input, textarea, select")
    ) {
      e.preventDefault();
      inspectorService.replaceLined();
      return;
    }
    // Ctrl+S in the pane: the Workbench's own Save (HX Edit's Save, then a pending preset name; the pane's browser keys are
    // off, so nothing else takes it). HX Edit's own Ctrl+S and File > Save Preset do not rename a pending name.
    if (
      (e.ctrlKey || e.metaKey) &&
      !e.shiftKey &&
      !e.altKey &&
      String(e.key).toLowerCase() === "s" &&
      server.visible &&
      !presetService.isPresetRenaming() &&
      !presetService.isLeaving()
    ) {
      e.preventDefault();
      presetService.confirmSavePreset();
      return;
    }
    if (e.key !== "Escape" || !server.visible) return;
    if (presetService.presetListOpen) presetService.closePresets();
    else if (layoutService.isMenuOpen) layoutService.closeMenu();
    else if (inspectorService.picking && !layoutService.view.full) inspectorService.closePicker();
    else if (layoutService.view.full || layoutService.view.half) layoutService.setView("escape");
  });
  layoutService.drawRail();
  layoutService.drawDrawer();
  let resizing = 0;
  if (window.ResizeObserver) {
    let boardHeight = 0;
    new ResizeObserver((entries) => {
      const h = Math.round(entries[0]?.contentRect.height ?? 0);
      if (layoutService.layout !== "stage" || h === boardHeight) {
        boardHeight = h;
        return;
      }
      boardHeight = h;
      cancelAnimationFrame(resizing);
      resizing = requestAnimationFrame(() => {
        if (server.catalog && server.state && !layoutService.view.full) chainService.publish();
      });
    }).observe($("board") as HTMLElement);
  }
  addEventListener("resize", () => {
    cancelAnimationFrame(resizing);
    resizing = requestAnimationFrame(() => {
      if (server.catalog && server.state && !layoutService.view.full) chainService.publish();
      layoutService.syncTool();
    });
  });
}
