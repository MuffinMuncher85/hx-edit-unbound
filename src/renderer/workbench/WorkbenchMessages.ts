// Turns the preload host's messages into Workbench service calls and state updates.

import { workbenchAddSelect, workbenchPicked } from "../../domain/workbench";
import type { ServerMessage } from "../../shared/protocol/messages";
import type { Block } from "../../shared/types/preset";
import type { Catalog } from "../../shared/types/catalog";
import type { FloorLookState } from "../../shared/types/floor";
import type { LibraryState } from "../../shared/types/library";
import type { PresetState } from "../../shared/types/preset";
import type { ToneTrayState } from "../../shared/types/tone3000";
import type { WorkbenchOptions } from "../../shared/types/app";
import type { ServerSnapshot } from "./services/ServerSnapshotStore";
import type { ChainService } from "./services/ChainService";
import type { InspectorService } from "./services/InspectorService";
import type { HistoryService } from "./services/HistoryService";
import type { LayoutViewService } from "./services/LayoutViewService";
import type { LevelsService } from "./services/LevelsService";
import type { FloorLookService } from "./services/FloorLookService";
import type { Tone3000Service } from "./services/Tone3000Service";
import type { LibraryService } from "./services/LibraryService";
import type { PresetNavigationService } from "./services/PresetNavigationService";
import type { DispatchFn, WorkbenchPickState } from "./WorkbenchFacadeTypes";

interface FacadeMessage {
  type?: string;
  kind?: string;
  data?: { text?: unknown; mode?: unknown; [key: string]: unknown } | null;
  state?: PresetState | null;
  catalog?: Catalog | null;
  dsp?: Record<string, unknown> | null;
  costs?: Record<string, number>;
  options?: WorkbenchOptions;
  text?: string;
  shown?: boolean;
  library?: LibraryState | null;
  prefs?: { levels?: unknown };
  tone?: ToneTrayState | null;
  look?: Record<string, unknown> | null;
  floor?: FloorLookState | null;
  usage?: unknown;
  previews?: unknown;
  pins?: unknown;
}

export interface WorkbenchMessageDeps {
  server: ServerSnapshot;
  onMessage: ((message: ServerMessage) => void) | null;
  dispatch: DispatchFn | null;
  chainService: ChainService;
  inspectorService: InspectorService;
  historyService: HistoryService;
  layoutService: LayoutViewService;
  levelsService: LevelsService;
  lookService: FloorLookService;
  toneService: Tone3000Service;
  libraryService: LibraryService;
  presetService: PresetNavigationService;
  pick: WorkbenchPickState;
  pickBlock: (block: Block, added?: boolean) => void;
  toast: (words: unknown) => void;
  stickyNote: (words: unknown) => void;
  render: () => void;
}

/** Returns the floor state. */
function floorState(server: ServerSnapshot, floor: ServerSnapshot["floor"]): void {
  server.floor = floor;
}

/** Resolves the local pick. */
function resolveLocalPick(deps: WorkbenchMessageDeps): void {
  const { pick, server } = deps;
  if (!pick.localPick || !server.state) return;
  const seen = workbenchPicked(pick.localPick, server.state.selected, server.state.blocks, Date.now());
  pick.localPick = seen.pick;
  if (!pick.localPick) return;
  server.state.selected = seen.selected;
  server.state.values = {};
  server.state.assign = null;
}

/** Implements the `settleAddedBlock` helper in the workbench messages module. */
function settleAddedBlock(deps: WorkbenchMessageDeps): void {
  const { chainService, server } = deps;
  if (!chainService.addFollow || !server.catalog || !server.catalog.nam?.[0]) return;
  const next = workbenchAddSelect(
    chainService.addFollow,
    server.state as PresetState,
    server.catalog.nam[0],
    Date.now(),
  );
  if (next.done) chainService.addFollow = null;
  if (next.select) deps.pickBlock(next.select as unknown as Block, true);
}

/** Creates the workbench receiver. */
export function createWorkbenchReceiver(deps: WorkbenchMessageDeps): (input: ServerMessage) => void {
  const {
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
    toast,
    stickyNote,
    render,
  } = deps;
  return (input: ServerMessage) => {
    if (!input || typeof input !== "object") return;
    const message = input as unknown as FacadeMessage;
    const priorState = server.state;
    onMessage?.(input);
    if (message.type === "catalog") {
      server.catalog = message.catalog ?? null;
      chainService.invalidate();
    } else if (message.type === "state") {
      const before = priorState && priorState.preset ? priorState.preset.setlist + ":" + priorState.preset.number : "",
        undoBefore = priorState && priorState.undoAt;
      server.state = message.state ?? null;
      // (a block picked here: shown picked until HX Edit's reading has it too; the values read meanwhile are the old
      // block's and wait; workbenchPicked)
      pick.hxSelected =
        server.state && server.state.selected ? { dsp: server.state.selected.dsp, id: server.state.selected.id } : null;
      pick.hxShown = server.state
        ? { selected: server.state.selected, values: server.state.values, assign: server.state.assign }
        : null;
      resolveLocalPick(deps);
      const nextState = server.state;
      const after = nextState && nextState.preset ? nextState.preset.setlist + ":" + nextState.preset.number : "";
      presetService.handleState(before, after);

      // (values set in other snapshots are shown as set until HX Edit's own record agrees: forgotten on another preset
      // or an undo)
      if (!nextState) return;
      if (
        before !== after ||
        (typeof undoBefore === "number" && typeof nextState.undoAt === "number" && nextState.undoAt < undoBefore)
      )
        inspectorService.snapHeld.clear();
      inspectorService.reconcile();
      historyService.settleUndo();
      historyService.settleStep();
      inspectorService.settleReplaced();
      settleAddedBlock(deps);
    } else if (message.type === "dsp") {
      server.dsp = (message.dsp as Record<string, unknown> | null) ?? null;
      chainService.invalidate();
    } else if (message.type === "dspCosts") {
      server.dspCosts = message.costs && typeof message.costs === "object" ? message.costs : {};
    } else if (message.type === "options") {
      server.options = (message.options as WorkbenchOptions) || {};
      // (the kept layout; an answer to an earlier pick that crosses a newer one is not followed)
      layoutService.applyServerLayout(server.options.layout ?? "");
      layoutService.drawRail();
      return;
    } else if (message.type === "notice") {
      // (a change refused: shown as it is)
      chainService.addFollow = null;
      inspectorService.clearTransient();
      toast(message.text);
      inspectorService.snapHeld.clear();
      render();
      return;
    } else if (message.type === "shown") {
      // (hidden, a tool's window goes back over HX Edit's own panel: shown again, it is placed over its frame again)
      server.visible = message.shown === true;
      layoutService.clearToolShown();
      if (!server.visible) {
        presetService.closePresets();
        layoutService.closeMenu();
        dispatch?.({ type: "clear-toast" });
      } else {
        render();
        layoutService.syncTool();
        levelsService.sync();
      }
      return;
    } else if (message.type === "toolClosed") {
      layoutService.toolClosed();
      return;
    } else if (message.type === "library") {
      server.library = message.library && typeof message.library === "object" ? message.library : null;
      layoutService.invalidateDrawer();
      libraryService.publish();
      layoutService.drawDrawer();
      return;
    } else if (message.type === "session" && message.kind === "toneEnded") {
      layoutService.toneGone();
      chainService.invalidate();
      if (server.state && server.catalog) chainService.publish();
      return;
    } else if (message.type === "session" && message.kind === "tone") {
      layoutService.toolArrived();
      server.toneTray = message.data || null;
      toneService.resetShown();
      toneService.refresh();
      layoutService.publishMini();
      chainService.publish();
      return;
    } else if (message.type === "session" && message.kind === "toolOpen") {
      layoutService.toolArrived();
      return;
    } else if (message.type === "session" && message.kind === "toolFailed") {
      layoutService.toolFailed(String(message.data?.text || "") || "Its window could not start.");
      return;
    } else if (message.type === "session" && message.kind === "presentation") {
      layoutService.toolPresentation(message.data?.mode as string | undefined);
      return;
    } else if (message.type === "session" && message.kind === "notice") {
      stickyNote(message.data?.text);
      return;
    } else if (message.type === "session") {
      levelsService.receiveSession(message.kind || "", message.data || {});
      return;
    } else if (message.type === "prefs") {
      levelsService.applyPrefs(message.prefs && message.prefs.levels);
      return;
    } else if (message.type === "tone") {
      server.tone = message.tone && typeof message.tone === "object" ? message.tone : null;
      if (layoutService.view.full === "tone") toneService.publish();
      return;
    } else if (message.type === "look") {
      server.look = message.look && typeof message.look === "object" ? message.look : null;
      lookService.resetShown();
    } else if (message.type === "floor") {
      floorState(server, (message.floor as FloorLookState | null) ?? null);
      return;
    } else if (message.type === "usage") {
      server.usage = Array.isArray(message.usage) ? message.usage : [];
    } else if (message.type === "previews") {
      server.previews = Array.isArray(message.previews) ? message.previews : [];
    } else if (message.type === "pins") {
      server.pins = Array.isArray(message.pins)
        ? (message.pins.filter((k: unknown) => typeof k === "string") as string[])
        : [];
      presetService.resetOnPins();
    } else return;
    render();
  };
}
