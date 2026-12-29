// The Workbench facade: wires the pure domain logic and OOP services into the React page. It is the only place in
// the renderer that talks to the preload host's actions and turns the server's messages into service calls.

import { workbenchSetlistName } from "../../domain/workbench";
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
import { createWorkbenchAskTracker } from "./WorkbenchAsks";
import { bindBoardResize, bindWorkbenchEvents, startWorkbenchTimers } from "./WorkbenchFacadeEvents";
import type { WorkbenchEventDeps } from "./WorkbenchFacadeEvents";
import { createBlockPicker } from "./WorkbenchFacadePicker";
import { renderWorkbench } from "./WorkbenchFacadeRender";
import type { WorkbenchRenderDeps } from "./WorkbenchFacadeRender";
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
  const { ask, editAskedAt } = createWorkbenchAskTracker(bridge, chainService);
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
    getEditAskedAt: editAskedAt,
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
  const renderDeps: WorkbenchRenderDeps = {
    server,
    chainService,
    historyService,
    inspectorService,
    presetService,
    layoutService,
    lookService,
    levelsService,
    libraryService,
    toneService,
  };
  const render = (): void => renderWorkbench(renderDeps);
  const { pick, pickBlock } = createBlockPicker({
    server,
    inspectorService,
    chainService,
    layoutService,
    ask,
    render,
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
  const { stickyNote, toast } = createNoticeSenders(dispatch);

  // ---- a question before something is done --------------------------------------------------------------------------
  // (resolves true, the typed text with withInput, or false)
  function confirmBox(words: string, ok?: string, withInput?: boolean | string): Promise<unknown> {
    if (typeof confirm === "function") return confirm(words, ok, withInput);
    return Promise.resolve(false);
  }

  function liftLibrary(event: DrawerLiftEvent, which: string, kind: DrawerKind | undefined, capture: LibraryRow): void {
    liftLibraryHelper(event, which, kind, capture, { libraryService, chainService, dispatch });
  }

  const eventDeps: WorkbenchEventDeps = {
    host,
    server,
    dispatch,
    ask,
    presetService,
    layoutService,
    inspectorService,
    chainService,
    blockFacts,
  };
  startWorkbenchTimers(eventDeps);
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
  bindWorkbenchEvents(eventDeps);
  layoutService.drawRail();
  layoutService.drawDrawer();
  bindBoardResize(eventDeps);
}
