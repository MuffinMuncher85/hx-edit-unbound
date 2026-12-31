// @vitest-environment happy-dom

import { act, createElement, createRef, Fragment } from "react";
import type { ReactNode, RefObject } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/renderer/workbench/WorkbenchFacade", () => ({ startWorkbenchEngine: vi.fn() }));

import { createHostBridge, HostBridgeProvider } from "../../src/renderer/shared/host/useHostBridge";
import { WorkbenchProvider } from "../../src/renderer/workbench/WorkbenchContext";
import { createWorkbenchStore } from "../../src/renderer/workbench/store/workbenchStore";
import type { WorkbenchStoreApi } from "../../src/renderer/workbench/store/types";
import { FocusProvider } from "../../src/renderer/focus/FocusContext";
import { createFocusStore } from "../../src/renderer/focus/store/focusStore";
import type { FocusStoreApi } from "../../src/renderer/focus/store/focusStore";
import WorkbenchHeader from "../../src/renderer/workbench/components/topbar/WorkbenchHeader";
import PresetBar from "../../src/renderer/workbench/components/topbar/PresetBar";
import SnapshotBar from "../../src/renderer/workbench/components/topbar/SnapshotBar";
import AppMenu from "../../src/renderer/workbench/components/topbar/AppMenu";
import WorkbenchBoard from "../../src/renderer/workbench/components/chain/WorkbenchBoard";
import StageScene from "../../src/renderer/workbench/components/chain/StageScene";
import { LibraryDragGhost } from "../../src/renderer/workbench/components/chain/WorkbenchBoardGhosts";
import WorkbenchInspector from "../../src/renderer/workbench/components/inspector/WorkbenchInspector";
import WorkbenchSide from "../../src/renderer/workbench/components/drawers/WorkbenchSide";
import Rail from "../../src/renderer/workbench/components/drawers/Rail";
import WorkbenchTool from "../../src/renderer/workbench/components/WorkbenchTool";
import WorkbenchView from "../../src/renderer/workbench/components/WorkbenchView";
import Tuner from "../../src/renderer/workbench/components/Tuner";
import WorkbenchConfirm from "../../src/renderer/workbench/components/WorkbenchConfirm";
import WorkbenchLeaveDialog from "../../src/renderer/workbench/components/WorkbenchLeaveDialog";
import FocusHeader from "../../src/renderer/focus/components/FocusHeader";
import FocusStage from "../../src/renderer/focus/components/FocusStage";
import FocusDeck from "../../src/renderer/focus/components/FocusDeck";
import FocusChainStrip from "../../src/renderer/focus/components/FocusChainStrip";
import FocusFloorPreview from "../../src/renderer/focus/components/FocusFloorPreview";
import FocusPicker from "../../src/renderer/focus/components/FocusPicker";
import FocusLookPanel from "../../src/renderer/focus/components/FocusLookPanel";

interface TraceGlobal {
  __HX_RENDER_TRACE__?: (name: string) => void;
}

const counts: Record<string, number> = {};

/** Reads the render count for a component name. */
function count(name: string): number {
  return counts[name] ?? 0;
}

/** Snapshots all counters before an action. */
function snapshot(): Record<string, number> {
  return { ...counts };
}

/** Asserts that none of the named components rendered since the snapshot. */
function expectZero(before: Record<string, number>, names: string[]): void {
  for (const name of names) expect(count(name) - (before[name] ?? 0), name).toBe(0);
}

/** Asserts that the named component rendered at least once since the snapshot. */
function expectMore(before: Record<string, number>, name: string): void {
  expect(count(name) - (before[name] ?? 0), name).toBeGreaterThan(0);
}

/** Runs a store action inside React's act() so subscriptions flush synchronously. */
function apply(action: () => void): void {
  act(action);
}

interface MountedWorkbench {
  root: Root;
  container: HTMLDivElement;
  store: WorkbenchStoreApi;
}

/** Mounts the real Workbench components under a provider with an injected isolated store. */
function mountWorkbench(): MountedWorkbench {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const store = createWorkbenchStore({ visible: true });
  const bridge = createHostBridge(null);
  const children: ReactNode = createElement(
    Fragment,
    null,
    createElement(WorkbenchBoard),
    createElement(WorkbenchInspector),
    createElement(WorkbenchSide),
    createElement(Rail),
    createElement(StageScene),
    createElement(WorkbenchTool),
    createElement(WorkbenchView),
    createElement(Tuner),
    createElement(WorkbenchConfirm),
    createElement(WorkbenchLeaveDialog),
    createElement(AppMenu),
    createElement(LibraryDragGhost),
  );
  const root = createRoot(container);
  act(() => {
    root.render(
      createElement(
        HostBridgeProvider,
        { bridge },
        createElement(WorkbenchProvider, { store }, createElement(WorkbenchHeader), children),
      ),
    );
  });
  return { root, container, store };
}

/** Unmounts a mounted Workbench tree and removes its container. */
function unmountWorkbench(mounted: MountedWorkbench): void {
  act(() => mounted.root.unmount());
  mounted.container.remove();
}

interface MountedFocus {
  root: Root;
  container: HTMLDivElement;
  store: FocusStoreApi;
}

/** Mounts the real Focus Mode components under a provider with an injected isolated store. */
function mountFocus(): MountedFocus {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const store = createFocusStore({ visible: true });
  const bridge = createHostBridge(null);
  const sceneRef: RefObject<HTMLElement | null> = createRef<HTMLElement>();
  const root = createRoot(container);
  act(() => {
    root.render(
      createElement(
        HostBridgeProvider,
        { bridge },
        createElement(
          FocusProvider,
          { store },
          createElement(FocusHeader),
          createElement(FocusStage, { sceneRef }),
          createElement(FocusDeck),
          createElement(FocusChainStrip),
          createElement(FocusFloorPreview),
          createElement(FocusPicker),
          createElement(FocusLookPanel),
        ),
      ),
    );
  });
  return { root, container, store };
}

/** Unmounts a mounted Focus tree and removes its container. */
function unmountFocus(mounted: MountedFocus): void {
  act(() => mounted.root.unmount());
  mounted.container.remove();
}

beforeEach(() => {
  for (const key of Object.keys(counts)) delete counts[key];
  (globalThis as TraceGlobal).__HX_RENDER_TRACE__ = (name) => {
    counts[name] = (counts[name] ?? 0) + 1;
  };
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  delete (globalThis as TraceGlobal).__HX_RENDER_TRACE__;
  document.body.innerHTML = "";
});

const DRAG_NO_BOARD = [
  "WorkbenchHeader",
  "PresetBar",
  "SnapshotBar",
  "WorkbenchInspector",
  "WorkbenchSide",
  "Rail",
  "StageScene",
  "WorkbenchTool",
  "WorkbenchView",
  "Tuner",
];

const DRAG_ZERO = [...DRAG_NO_BOARD, "WorkbenchBoard"];
const OVERLAY_ZERO = [...DRAG_ZERO];
const MENU_ZERO = [...DRAG_NO_BOARD, "WorkbenchBoard"];
const TUNER_ZERO = [
  "WorkbenchBoard",
  "WorkbenchInspector",
  "WorkbenchHeader",
  "PresetBar",
  "SnapshotBar",
  "WorkbenchSide",
  "Rail",
  "StageScene",
  "WorkbenchTool",
  "WorkbenchView",
];
const DIALOG_ZERO = [...TUNER_ZERO];
const INSPECTOR_ZERO = [
  "WorkbenchBoard",
  "WorkbenchHeader",
  "PresetBar",
  "SnapshotBar",
  "WorkbenchSide",
  "Rail",
  "Tuner",
];

describe("Workbench render isolation (SC-001/SC-002)", () => {
  it("does not redraw chrome, inspector, drawers or the board while dragging at a fixed target", () => {
    const mounted = mountWorkbench();
    try {
      const allowed = [0, 1];
      const target = { kind: "slot" as const, dsp: 0, lane: 0, place: 0 };
      apply(() => mounted.store.getState().setLibraryDrag({ which: "captures", allowed, target, x: 1, y: 1 }));
      const before = snapshot();
      apply(() => mounted.store.getState().setLibraryDrag({ which: "captures", allowed, target, x: 40, y: 60 }));
      expectZero(before, DRAG_ZERO);
      expectMore(before, "LibraryDragGhost");

      const moved = snapshot();
      apply(() => mounted.store.getState().setLibraryDrag({ which: "captures", allowed, target: null, x: 40, y: 60 }));
      expectZero(moved, DRAG_NO_BOARD);
      expectMore(moved, "WorkbenchBoard");
    } finally {
      unmountWorkbench(mounted);
    }
  });

  it("does not redraw panels on showToast/clearToast", () => {
    const mounted = mountWorkbench();
    try {
      const before = snapshot();
      apply(() => mounted.store.getState().showToast("Saved"));
      expectZero(before, OVERLAY_ZERO);
      const shown = snapshot();
      apply(() => mounted.store.getState().clearToast());
      expectZero(shown, OVERLAY_ZERO);
    } finally {
      unmountWorkbench(mounted);
    }
  });

  it("does not redraw panels on app menu open and close", () => {
    const mounted = mountWorkbench();
    try {
      const before = snapshot();
      apply(() =>
        mounted.store.getState().setAppMenu({
          layouts: [],
          menuRow: false,
          menuBar: false,
          realNames: false,
          checkLabel: "",
        }),
      );
      expectZero(before, MENU_ZERO);
      expectMore(before, "AppMenu");
      const shown = snapshot();
      apply(() => mounted.store.getState().setAppMenu(null));
      expectZero(shown, MENU_ZERO);
    } finally {
      unmountWorkbench(mounted);
    }
  });

  it("does not redraw panels on toggleTuner", () => {
    const mounted = mountWorkbench();
    try {
      const before = snapshot();
      apply(() => mounted.store.getState().toggleTuner());
      expectZero(before, TUNER_ZERO);
      expectMore(before, "Tuner");
      const shown = snapshot();
      apply(() => mounted.store.getState().toggleTuner());
      expectZero(shown, TUNER_ZERO);
    } finally {
      unmountWorkbench(mounted);
    }
  });

  it("does not redraw panels on setConfirm and setLeave", () => {
    const mounted = mountWorkbench();
    try {
      const before = snapshot();
      apply(() =>
        mounted.store.getState().setConfirm({
          id: 1,
          message: "Clear?",
          okLabel: "OK",
          withInput: false,
          initial: "",
        }),
      );
      expectZero(before, DIALOG_ZERO);
      expectMore(before, "WorkbenchConfirm");
      const confirmShown = snapshot();
      apply(() => mounted.store.getState().setConfirm(null));
      expectZero(confirmShown, DIALOG_ZERO);

      const leaveBefore = snapshot();
      apply(() =>
        mounted.store.getState().setLeave({
          id: 2,
          title: "Leave?",
          message: "Unsaved changes",
          saveLabel: "Save then load",
          dropTitle: "Don't save",
          saveTitle: "Save first",
        }),
      );
      expectZero(leaveBefore, DIALOG_ZERO);
      expectMore(leaveBefore, "WorkbenchLeaveDialog");
      const leaveShown = snapshot();
      apply(() => mounted.store.getState().setLeave(null));
      expectZero(leaveShown, DIALOG_ZERO);
    } finally {
      unmountWorkbench(mounted);
    }
  });

  it("does not redraw the board, header, bars, drawers or tuner on setInspector", () => {
    const mounted = mountWorkbench();
    try {
      const before = snapshot();
      apply(() =>
        mounted.store.getState().setInspector({
          mode: "empty",
          layout: "workbench",
          panelTab: "block",
          block: null,
          realBlock: null,
          view: null,
          coming: false,
          adding: null,
          picker: null,
          endpoint: null,
          state: null,
          catalog: null,
          dsp: null,
          costs: {},
        }),
      );
      expectZero(before, INSPECTOR_ZERO);
      expectMore(before, "WorkbenchInspector");
    } finally {
      unmountWorkbench(mounted);
    }
  });
});

describe("Focus Mode render isolation (SC-003)", () => {
  const PICKER_ZERO = [
    "FocusStage",
    "FocusDeck",
    "FocusChainStrip",
    "FocusHeader",
    "FocusFloorPreview",
    "FocusLookPanel",
  ];
  const LOOK_ZERO = ["FocusStage", "FocusDeck", "FocusChainStrip", "FocusHeader", "FocusFloorPreview", "FocusPicker"];
  const TOAST_ZERO = [
    "FocusStage",
    "FocusDeck",
    "FocusChainStrip",
    "FocusFloorPreview",
    "FocusPicker",
    "FocusLookPanel",
  ];
  const FLOOR_ZERO = ["FocusStage", "FocusDeck", "FocusChainStrip", "FocusPicker", "FocusLookPanel"];

  it("redraws only the picker for query and kind changes", () => {
    const mounted = mountFocus();
    try {
      apply(() => mounted.store.getState().openPicker("amp", "Amp"));
      const before = snapshot();
      apply(() => mounted.store.getState().setPickerQuery("delay"));
      expectZero(before, PICKER_ZERO);
      expectMore(before, "FocusPicker");
      const kindBefore = snapshot();
      apply(() => mounted.store.getState().setPickerKind("Delay"));
      expectZero(kindBefore, PICKER_ZERO);
      expectMore(kindBefore, "FocusPicker");
    } finally {
      unmountFocus(mounted);
    }
  });

  it("redraws only the look panel for find, tab, part and kind changes", () => {
    const mounted = mountFocus();
    try {
      apply(() => mounted.store.getState().openLook("block"));
      for (const action of [
        () => mounted.store.getState().setLookFind("studio"),
        () => mounted.store.getState().setLookTab("preset"),
        () => mounted.store.getState().setLookPart("picture"),
        () => mounted.store.getState().setLookKind("amp"),
      ]) {
        const before = snapshot();
        apply(action);
        expectZero(before, LOOK_ZERO);
        expectMore(before, "FocusLookPanel");
      }
    } finally {
      unmountFocus(mounted);
    }
  });

  it("redraws only the header on showToast/clearToast", () => {
    const mounted = mountFocus();
    try {
      const before = snapshot();
      apply(() => mounted.store.getState().showToast("Notice"));
      expectZero(before, TOAST_ZERO);
      expectMore(before, "FocusHeader");
      const shown = snapshot();
      apply(() => mounted.store.getState().clearToast());
      expectZero(shown, TOAST_ZERO);
    } finally {
      unmountFocus(mounted);
    }
  });

  it("redraws only the header and floor preview on floor preview changes", () => {
    const mounted = mountFocus();
    try {
      const before = snapshot();
      apply(() => mounted.store.getState().setFloorPreview(false));
      expectZero(before, FLOOR_ZERO);
      expectMore(before, "FocusHeader");
      expectMore(before, "FocusFloorPreview");
    } finally {
      unmountFocus(mounted);
    }
  });
});
