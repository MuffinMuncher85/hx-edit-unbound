"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const ROOT = path.resolve(__dirname, "..");
const RENDERER = path.join(ROOT, "src", "renderer");
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

test("the renderer is a React 19 application built with Vite", async () => {
  assert.match(manifest.dependencies.react, /^19\./);
  assert.match(manifest.dependencies["react-dom"], /^19\./);
  assert.match(manifest.scripts.build, /build:main && npm run build:preload && npm run build:renderer/);
  assert.match(manifest.scripts.start, /npm run build && electron \./);
  assert.ok(manifest.devDependencies.vite);
  assert.ok(manifest.devDependencies["@vitejs/plugin-react"]);
  assert.equal(manifest.scripts["build:renderer"], "vite build");
  assert.ok(manifest.build.extraResources.some((entry) => entry.from === "build/renderer" && entry.to === "renderer"));
});

test("chain drag drops find the nearest place within reach", async () => {
  const { workbenchNearestSlot, WORKBENCH_DROP_REACH } = await import(
    pathToFileURL(path.join(ROOT, "build", "domain", "workbench", "index.js")).href
  );
  const slots = [
    { dsp: 0, lane: 0, place: 0, x: 100, y: 100 },
    { dsp: 1, lane: 0, place: 0, x: 130, y: 128 },
    { dsp: 0, lane: 1, place: 4, x: 600, y: 100 },
  ];
  assert.deepEqual(workbenchNearestSlot(slots, 118, 118), { dsp: 1, lane: 0, place: 0 });
  assert.deepEqual(workbenchNearestSlot(slots, 90, 90), { dsp: 0, lane: 0, place: 0 });
  assert.deepEqual(workbenchNearestSlot(slots, 139, 118), { dsp: 1, lane: 0, place: 0 });
  assert.equal(workbenchNearestSlot(slots, 130 + WORKBENCH_DROP_REACH, 128), null);
  assert.equal(workbenchNearestSlot(slots, 300, 300), null);

  const board = fs.readFileSync(path.join(RENDERER, "workbench", "components", "chain", "WorkbenchBoard.tsx"), "utf8");
  assert.match(board, /const branchY = sizes\.YA \+ 44/);
  assert.ok(board.includes("slot(k, branchY, 1, p, true)"));
  assert.ok(!board.includes("slot(k, sizes.YB, 1, p, true)"));
});

test("both pages use one React entry with grouped controller logic modules", () => {
  const workbench = fs.readFileSync(path.join(RENDERER, "workbench.html"), "utf8");
  const focus = fs.readFileSync(path.join(RENDERER, "focus_view.html"), "utf8");
  assert.match(workbench, /<div id="app"><\/div>/);
  assert.match(focus, /<div class="app empty" id="app"><\/div>/);
  for (const [html, page] of [
    [workbench, "workbench"],
    [focus, "focus"],
  ]) {
    assert.match(html, new RegExp(`<body data-page="${page}">`));
    assert.match(html, /<script type="module" src="\.\/app\.tsx"><\/script>/);
    assert.ok(!html.includes("workbench_layout.js"));
    assert.ok(!html.includes("floor_packs.js"));
    assert.ok(!html.includes("<style>"));
    assert.ok(!html.includes("const $ = id => document.getElementById(id)"));
  }
  const app = fs.readFileSync(path.join(RENDERER, "app.tsx"), "utf8");
  assert.match(app, /createRoot\(container\)/);
  assert.match(app, /root\.render\(/);
  assert.ok(!app.includes("flushSync"));
  assert.ok(!app.includes("initWorkbench"));
  assert.ok(!app.includes("workbench-controller.js"));
  assert.match(app, /createHostBridge\(\)/);
  assert.match(app, /<HostBridgeProvider bridge=\{bridge\}>/);
  assert.match(app, /\{boot\.live \? <LiveBanner \/> : null\}/);
  assert.ok(!app.includes("initFocusView"));
  for (const name of ["workbench", "focus"]) {
    assert.ok(fs.statSync(path.join(RENDERER, name)).isDirectory());
    assert.ok(!fs.existsSync(path.join(RENDERER, name, "main.jsx")));
  }

  const logic = path.join(ROOT, "src", "domain", "workbench");
  const modules = {
    "chain/chain.ts": ["workbenchPaths", "workbenchName"],
    "history/pending.ts": ["workbenchPending", "workbenchAdded"],
    "chain/selection.ts": ["workbenchPick", "workbenchSceneSettled"],
    "history/history.ts": ["workbenchOwnSteps", "workbenchUndoRedo"],
    "chain/layout.ts": ["workbenchLayoutOf", "workbenchView", "workbenchSwitchSide"],
    "presets/save-state.ts": ["workbenchUnsaved", "workbenchPreviewMark"],
    "levels/levels.ts": ["workbenchLevelTarget", "workbenchLevelPlan"],
    "presets/names.ts": ["workbenchNameTyped", "workbenchPendingNamed"],
    "presets/setlists.ts": ["workbenchSetlistName", "workbenchBackAsk"],
    "library/slots.ts": ["workbenchSlotCount", "workbenchVersionPlace"],
    "library/notices.ts": ["workbenchStatusOwner", "workbenchFirmwareNote"],
  };
  for (const [name, exports] of Object.entries(modules)) {
    const source = fs.readFileSync(path.join(logic, name), "utf8");
    for (const helper of exports) assert.match(source, new RegExp(`export (?:function|const) ${helper}\\b`), name);
  }
  const index = fs.readFileSync(path.join(logic, "index.ts"), "utf8");
  for (const folder of ["chain", "history", "levels", "library", "presets"]) {
    assert.ok(index.includes(`export * from "./${folder}`), folder);
  }
  const enginePath = path.join(RENDERER, "workbench", "WorkbenchFacade.ts");
  const engine = fs.readFileSync(enginePath, "utf8");
  assert.match(engine, /from "\.\.\/\.\.\/domain\/workbench"/);
  assert.match(engine, /from "\.\.\/floor_packs\/index"/);
  assert.ok(!fs.existsSync(path.join(RENDERER, "workbench", "runtime.js")));
  assert.ok(!fs.existsSync(path.join(RENDERER, "workbench", "workbench-controller.js")));
  assert.ok(!fs.existsSync(path.join(RENDERER, "focus", "focus-controller.js")));
  const focusContext = fs.readFileSync(path.join(RENDERER, "focus", "FocusContext.tsx"), "utf8");
  assert.match(focusContext, /export function useFocusStore/);
  assert.match(focusContext, /createFocusStore\(/);
  assert.ok(!focusContext.includes("useReducer("));
  const focusStore = [
    fs.readFileSync(path.join(RENDERER, "focus", "store", "focusServerSlice.ts"), "utf8"),
    fs.readFileSync(path.join(RENDERER, "focus", "store", "focusUiSlice.ts"), "utf8"),
  ].join("\n");
  for (const field of ["catalog", "state", "dsp", "look", "floor", "picking", "lookOpen", "lookTab", "toast"]) {
    assert.ok(focusStore.includes(field), field);
  }
  for (const name of [
    "hooks/useGearCutout.ts",
    "hooks/useFocusLook.ts",
    "components/FocusHeader.tsx",
    "components/FocusChainStrip.tsx",
    "components/FocusStage.tsx",
    "components/FocusDeck.tsx",
    "components/FocusFloorPreview.tsx",
    "components/FocusPicker.tsx",
    "components/FocusLookPanel.tsx",
  ]) {
    assert.ok(fs.statSync(path.join(RENDERER, "focus", name)).isFile(), name);
  }
  assert.ok(!fs.existsSync(path.join(RENDERER, "workbench_layout.js")));
  const vite = fs.readFileSync(path.join(ROOT, "vite.config.ts"), "utf8");
  assert.ok(!vite.includes("workbench_layout.js"));
  assert.ok(!vite.includes("floor_packs.js"));
});

test("Workbench state and page shell are React modules with the target feature folders", () => {
  const context = fs.readFileSync(path.join(RENDERER, "workbench", "WorkbenchContext.tsx"), "utf8");
  assert.match(context, /export function useWorkbenchStore/);
  assert.ok(!context.includes("useReducer("));
  assert.ok(!context.includes("ServerSnapshotStore"));
  const workbenchStore = fs.readFileSync(path.join(RENDERER, "workbench", "store", "workbenchStore.ts"), "utf8");
  assert.match(workbenchStore, /export function createWorkbenchStore/);
  assert.match(workbenchStore, /export function createServerReader/);
  const slices = [
    "serverSlice",
    "chainSlice",
    "inspectorSlice",
    "layoutSlice",
    "presetSlice",
    "viewsSlice",
    "overlaySlice",
  ]
    .map((name) => fs.readFileSync(path.join(RENDERER, "workbench", "store", `${name}.ts`), "utf8"))
    .join("\n");
  for (const name of [
    "createServerSlice",
    "createChainSlice",
    "createInspectorSlice",
    "createLayoutSlice",
    "createPresetSlice",
    "createViewsSlice",
    "createOverlaySlice",
  ]) {
    assert.ok(slices.includes(name), name);
  }
  const store = fs.readFileSync(path.join(RENDERER, "workbench", "services", "ServerSnapshotStore.ts"), "utf8");
  for (const name of [
    "catalog",
    "state",
    "dsp",
    "dspCosts",
    "look",
    "floor",
    "library",
    "session",
    "tone",
    "notice",
    "options",
  ]) {
    assert.ok(store.includes(name), name);
  }
  const page = fs.readFileSync(path.join(RENDERER, "workbench", "WorkbenchPage.tsx"), "utf8");
  assert.match(page, /<WorkbenchProvider>/);
  assert.match(page, /useWorkbenchRuntime/);
  assert.match(page, /<WorkbenchLeaveDialog \/>/);
  assert.match(page, /<StickyNote text=\{sticky\}/);
  assert.match(page, /<WorkbenchConfirm \/>/);
  const files = [
    "components/topbar/WorkbenchHeader.tsx",
    "components/topbar/PresetDropdown.tsx",
    "components/topbar/SnapshotBar.tsx",
    "components/topbar/AppMenu.tsx",
    "components/chain/WorkbenchBoard.tsx",
    "components/chain/StageScene.tsx",
    "components/inspector/WorkbenchInspector.tsx",
    "components/inspector/BlockControls.tsx",
    "components/inspector/EndpointPicker.tsx",
    "components/inspector/BypassTab.tsx",
    "components/inspector/SnapshotTab.tsx",
    "components/inspector/ClassicEditArea.tsx",
    "components/picker/ModelCapturePicker.tsx",
    "components/drawers/WorkbenchSide.tsx",
    "components/drawers/Rail.tsx",
    "components/drawers/PresetDrawer.tsx",
    "components/drawers/CaptureDrawer.tsx",
    "components/drawers/IrDrawer.tsx",
    "components/drawers/LibraryDrawer.tsx",
    "components/drawers/DrawerContextMenu.tsx",
    "components/views/PresetGridView.tsx",
    "components/views/FloorLookView.tsx",
    "components/views/LevelsView.tsx",
    "components/views/LibraryView.tsx",
    "components/views/Tone3000View.tsx",
    "components/WorkbenchFirmwareNote.tsx",
    "components/WorkbenchConfirm.tsx",
    "components/KnobDefs.tsx",
    "components/WorkbenchPicturePicker.tsx",
    "components/topbar/PresetBar.tsx",
    "components/Tuner.tsx",
    "tuner-audio.ts",
    "hooks/useChainDrag.ts",
    "hooks/useSaveFlow.ts",
    "hooks/useRename.ts",
    "hooks/useSetlistBrowse.ts",
    "hooks/useTunerAudio.ts",
  ];
  for (const name of files) assert.ok(fs.statSync(path.join(RENDERER, "workbench", name)).isFile(), name);
  const hard = fs.readFileSync(path.join(RENDERER, "workbench", "components", "topbar", "WorkbenchHeader.tsx"), "utf8");
  assert.match(hard, /id="menuButton"/);
  assert.match(hard, /<svg className="mark" viewBox="0 0 32 32"/);
  assert.ok(!hard.includes('<svg className="app"'));
  const topbarCss = fs.readFileSync(path.join(RENDERER, "static", "css", "topbar.css"), "utf8");
  assert.match(topbarCss, /\.logo \.mark \{[^}]*width: 28px;\s*height: 28px;/);
  assert.match(topbarCss, /\.icon\.tuner-btn,\s*\.icon\.settings-btn \{[^}]*width: auto;/);
  assert.match(hard, /id="save"/);
  assert.match(hard, /id="tuner"/);
  assert.match(hard, /<Toast text=\{toast\}/);
  const note = fs.readFileSync(path.join(RENDERER, "workbench", "components", "WorkbenchFirmwareNote.tsx"), "utf8");
  assert.match(note, /workbenchFirmwareNote\(options, dismissed\)/);
  assert.match(note, /dismissFirmware\(/);
  for (const field of [
    "toast",
    "sticky",
    "firmwareDismissed",
    "picturePicker",
    "snapshots",
    "snapshotRename",
    "viewHeader",
    "presetBar",
    "presetRename",
    "presetList",
    "presetListOpen",
    "appMenu",
    "transport",
    "stage",
  ])
    assert.ok(slices.includes(field), field);
  assert.ok(slices.includes("presetDrawer"));
  const engine = fs.readFileSync(path.join(RENDERER, "workbench", "WorkbenchFacade.ts"), "utf8");
  assert.ok(!fs.existsSync(path.join(RENDERER, "workbench", "runtime.js")));
  assert.ok(!fs.existsSync(path.join(RENDERER, "workbench", "hooks", "useWorkbenchRuntime.js")));
  assert.match(engine, /export function startWorkbenchEngine\(/);
  assert.ok(!engine.includes("createRoot"));
  assert.ok(!engine.includes("actions.current"));
  for (const gone of [
    "drawLibrary",
    "drawFloorSlots",
    "drawPanel",
    "drawChain",
    "drawPath",
    "drawPicker",
    "drawEndpointPicker",
    "drawTone",
    "drawTray",
    "drawEdit",
    "drawMini",
    "drawFrames",
    "drawLook",
    "drawLevels",
  ]) {
    assert.ok(!new RegExp("function " + gone + "\\b").test(engine), gone);
  }
  for (const field of ["board", "inspector"]) {
    assert.ok(engine.includes(field), field);
  }
  assert.ok(
    fs.readFileSync(path.join(RENDERER, "workbench", "services", "LevelsService.ts"), "utf8").includes("setLevelsView"),
  );
  assert.ok(
    fs.readFileSync(path.join(RENDERER, "workbench", "services", "Tone3000Service.ts"), "utf8").includes("setToneView"),
  );
  assert.ok(
    fs
      .readFileSync(path.join(RENDERER, "workbench", "services", "FloorLookService.ts"), "utf8")
      .includes("setLookView"),
  );
  assert.ok(
    fs
      .readFileSync(path.join(RENDERER, "workbench", "services", "LibraryService.ts"), "utf8")
      .includes("setLibraryView"),
  );
  assert.match(context, /startWorkbenchEngine\(bridge, confirm, actions, store\)/);
  assert.ok(context.includes("createWorkbenchStore"));
  assert.match(context, /actions = useRef<WorkbenchActions>/);
  const boardView = fs.readFileSync(
    path.join(RENDERER, "workbench", "components", "chain", "WorkbenchBoard.tsx"),
    "utf8",
  );
  assert.match(boardView, /useOptionalWorkbenchStore\(/);
  assert.match(boardView, /useShallow\(/);
  assert.match(boardView, /useChainDrag\(/);
  assert.ok(boardView.includes("act.chainMove"));
  const inspectorView = fs.readFileSync(
    path.join(RENDERER, "workbench", "components", "inspector", "WorkbenchInspector.tsx"),
    "utf8",
  );
  assert.match(inspectorView, /useOptionalWorkbenchStore\(/);
  assert.match(inspectorView, /ModelCapturePicker/);
  assert.match(inspectorView, /ClassicEditArea/);
  assert.match(inspectorView, /BlockControls/);
  const viewShell = fs.readFileSync(path.join(RENDERER, "workbench", "components", "WorkbenchView.tsx"), "utf8");
  for (const view of ["PresetGridView", "FloorLookView", "LevelsView", "LibraryView", "Tone3000View"])
    assert.ok(viewShell.includes(view), view);
  assert.ok(viewShell.includes("state.mini"));
  const sideShell = fs.readFileSync(
    path.join(RENDERER, "workbench", "components", "drawers", "WorkbenchSide.tsx"),
    "utf8",
  );
  for (const drawer of ["PresetDrawer", "CaptureDrawer", "IrDrawer"]) assert.ok(sideShell.includes(drawer), drawer);
  const toolShell = fs.readFileSync(path.join(RENDERER, "workbench", "components", "WorkbenchTool.tsx"), "utf8");
  assert.match(toolShell, /const tool = useWorkbenchStore\(\(state\) => state\.tool\)/);
  const leave = fs.readFileSync(path.join(RENDERER, "workbench", "components", "WorkbenchLeaveDialog.tsx"), "utf8");
  assert.match(leave, /createPortal\(/);
  assert.match(leave, /actions.leaveAnswer/);
  assert.match(
    fs.readFileSync(path.join(RENDERER, "workbench", "hooks", "useSaveFlow.ts"), "utf8"),
    /useWorkbenchStore\(/,
  );
  assert.match(
    fs.readFileSync(path.join(RENDERER, "workbench", "components", "topbar", "WorkbenchHeader.tsx"), "utf8"),
    /useSaveFlow\(\)/,
  );
  assert.match(
    fs.readFileSync(path.join(RENDERER, "workbench", "hooks", "useRename.ts"), "utf8"),
    /useWorkbenchStore\(/,
  );
  assert.match(
    fs.readFileSync(path.join(RENDERER, "workbench", "components", "topbar", "PresetBar.tsx"), "utf8"),
    /useRename\(\)/,
  );
  assert.match(
    fs.readFileSync(path.join(RENDERER, "workbench", "hooks", "useSetlistBrowse.ts"), "utf8"),
    /useWorkbenchRuntime\(/,
  );
  assert.match(
    fs.readFileSync(path.join(RENDERER, "workbench", "components", "topbar", "PresetDropdown.tsx"), "utf8"),
    /useSetlistBrowse\(\)/,
  );
  assert.ok(!engine.includes("MutationObserver"));
  assert.ok(!engine.includes('document.querySelector("body > .modal'));
  for (const gone of [
    "document.createElement",
    ".innerHTML",
    "replaceChildren",
    "insertAdjacentHTML",
    ".classList.add(",
    ".classList.remove(",
    ".classList.toggle(",
  ])
    assert.ok(!engine.includes(gone), gone);
  assert.ok(
    !/^let (?:catalog|state|dsp|options|visible|costs|toneStatus|pins|look|lib|usage|previews|toneTray)\b/m.test(
      engine,
    ),
  );
  assert.match(
    fs.readFileSync(path.join(RENDERER, "workbench", "WorkbenchMessages.ts"), "utf8"),
    /applyServerMessage\(input\)/,
  );
  assert.match(page, /const appClass =\s*"app lay-"/);
  assert.ok(page.includes("frame.full") && page.includes("frame.half") && page.includes("frame.drawer"));
  assert.ok(boardView.includes("state.libraryDrag"));
  assert.match(
    fs.readFileSync(path.join(RENDERER, "workbench", "components", "drawers", "LibraryDrawer.tsx"), "utf8"),
    /actions\.drawerLift\(data\.which, row\.item, event\)/,
  );
  assert.match(sideShell, /draggingFiles\(event: DragEvent/);
  assert.match(sideShell, /onDrop\(event: DragEvent/);
  assert.match(sideShell, /actions\.importDrop\(drawer, files\)/);
  const actionBindings = fs.readFileSync(path.join(RENDERER, "workbench", "WorkbenchActionBindings.ts"), "utf8");
  assert.match(actionBindings, /actions\.importDrop = \(which, files\)/);
  assert.match(actionBindings, /importingDrops/);
  assert.match(actionBindings, /host\.importDrop\(which, files\)/);
  const layoutModels = fs.readFileSync(path.join(RENDERER, "workbench", "services", "LayoutViewModels.ts"), "utf8");
  assert.match(layoutModels, /word\(\s*"Drop \.nam captures here/);
  assert.match(layoutModels, /word\(\s*"Drop \.wav IRs here/);
  assert.match(actionBindings, /actions\.drawerDelete = \(which, item\)/);
  assert.match(actionBindings, /do: "storeRemove"/);
  assert.match(actionBindings, /ask\("clear", \{ slots: \[item\.slot\] \}\)/);
  const libraryDrawer = fs.readFileSync(
    path.join(RENDERER, "workbench", "components", "drawers", "LibraryDrawer.tsx"),
    "utf8",
  );
  assert.match(libraryDrawer, /onContextMenu=/);
  assert.match(libraryDrawer, /act\?\.drawerDelete\(/);
  assert.match(libraryDrawer, /DrawerContextMenu/);
  const contextMenu = fs.readFileSync(
    path.join(RENDERER, "workbench", "components", "drawers", "DrawerContextMenu.tsx"),
    "utf8",
  );
  assert.match(contextMenu, /role="menu"/);
  assert.match(contextMenu, /className="cmdelete"/);
  assert.match(contextMenu, /Delete/);
  assert.match(contextMenu, /createPortal\(/);
  const drawersCss = fs.readFileSync(path.join(RENDERER, "static", "css", "drawers.css"), "utf8");
  assert.match(drawersCss, /\.ctxmenu \.cmdelete/);
  const preload = fs.readFileSync(path.join(ROOT, "src", "preload", "preload.ts"), "utf8");
  assert.match(preload, /webUtils\.getPathForFile\(file\)/);
  assert.match(preload, /importDrop\(kind, files\)/);
  assert.match(preload, /exportPreset/);
  assert.match(preload, /onMenuAction/);
  assert.ok(!preload.includes("getElementById"));
  assert.ok(!preload.includes('addEventListener("click"'));
  assert.match(preload, /exposeInMainWorld\("hxApi"/);
});

test("classic page scripts and window globals are gone", () => {
  for (const name of ["pane_controls.js", "live-banner.js", "demo-helpers.js"]) {
    assert.ok(!fs.existsSync(path.join(RENDERER, name)), name);
  }
  for (const name of ["workbench.html", "focus_view.html"]) {
    const html = fs.readFileSync(path.join(RENDERER, name), "utf8");
    assert.ok(!html.includes("pane_controls.js"), name);
    assert.ok(!html.includes("live-banner.js"), name);
    assert.ok(!html.includes("demo-helpers.js"), name);
    assert.ok(html.includes('<script src="/api/boot.js"></script>'), name);
  }
  const vite = fs.readFileSync(path.join(ROOT, "vite.config.ts"), "utf8");
  assert.ok(!vite.includes("CLASSIC_SCRIPTS"));
  assert.ok(!vite.includes("classicScripts"));
  for (const name of ["workbench/WorkbenchFacade.ts"]) {
    const source = fs.readFileSync(path.join(RENDERER, name), "utf8");
    assert.ok(!source.includes("Object.defineProperties(window"), name);
    assert.ok(!source.includes("window.workbenchReceive"), name);
    assert.ok(!source.includes("window.focusReceive"), name);
    assert.ok(!source.includes('host.addEventListener("message"'), name);
  }
  for (const name of [
    "FocusContext.tsx",
    "FocusPage.tsx",
    "hooks/useGearCutout.ts",
    "hooks/useFocusLook.ts",
    "components/FocusHeader.tsx",
    "components/FocusChainStrip.tsx",
    "components/FocusStage.tsx",
    "components/FocusDeck.tsx",
    "components/FocusFloorPreview.tsx",
    "components/FocusPicker.tsx",
    "components/FocusLookPanel.tsx",
  ]) {
    const source = fs.readFileSync(path.join(RENDERER, "focus", name), "utf8");
    assert.ok(!source.includes("window.focusReceive"), name);
    assert.ok(!source.includes("Object.defineProperties(window"), name);
  }
  const demo = fs.readFileSync(path.join(RENDERER, "shared", "components", "DemoTonePanel.tsx"), "utf8");
  assert.ok(demo.includes("TONE3000 · demo selection"));
  assert.ok(demo.includes("demoTone"));
  assert.ok(!demo.includes("MutationObserver"));
});

test("shared controls, host bridge and live status are ES modules with explicit inputs", async () => {
  for (const name of [
    "shared/controls/format.ts",
    "shared/controls/useParamDrag.ts",
    "shared/controls/ParamControl.tsx",
    "shared/host/useHostBridge.ts",
    "shared/host/useLiveStatus.ts",
    "shared/components/LiveBanner.tsx",
    "shared/components/DemoTonePanel.tsx",
    "shared/components/ConfirmDialog.tsx",
    "shared/components/Toast.tsx",
  ]) {
    assert.ok(fs.statSync(path.join(RENDERER, name)).isFile(), name);
  }
  const bridgeSource = fs.readFileSync(path.join(RENDERER, "shared", "host", "useHostBridge.ts"), "utf8");
  assert.ok(bridgeSource.includes('host.addEventListener("message"'));
  assert.ok(bridgeSource.includes('host.removeEventListener("message"'));
  assert.match(bridgeSource, /JSON\.stringify\(\{\s*name, value: value \?\? null\s*\}\)/);
});

test("the UI is split into React components and styles stay in CSS files", () => {
  const components = [
    "workbench/WorkbenchPage.tsx",
    "workbench/components/topbar/WorkbenchHeader.tsx",
    "workbench/components/drawers/WorkbenchSide.tsx",
    "workbench/components/chain/WorkbenchBoard.tsx",
    "workbench/components/inspector/WorkbenchInspector.tsx",
    "workbench/components/WorkbenchTool.tsx",
    "workbench/components/WorkbenchView.tsx",
    "workbench/components/WorkbenchFirmwareNote.tsx",
    "focus/FocusPage.tsx",
    "focus/components/FocusHeader.tsx",
    "focus/components/FocusStage.tsx",
    "focus/components/FocusLookPanel.tsx",
    "focus/components/FocusPicker.tsx",
    "focus/components/FocusFloorPreview.tsx",
    "focus/components/FocusDeck.tsx",
  ];
  for (const name of components) {
    const source = fs.readFileSync(path.join(RENDERER, name), "utf8");
    assert.match(source, /export default function /, name);
    assert.ok(!source.includes("<style"), name);
    assert.ok(!/\bconst STYLE\s*=/.test(source), name);
  }
  for (const name of ["workbench.css", "focus_view.css", "demo-tone.css", "live-banner.css", "floor_packs.css"]) {
    assert.ok(fs.statSync(path.join(RENDERER, "static", "css", name)).isFile(), name);
  }
  assert.ok(fs.statSync(path.join(RENDERER, "static", "img")).isDirectory());
  assert.ok(!fs.existsSync(path.join(RENDERER, "images")));
  const workbenchCss = fs.readFileSync(path.join(RENDERER, "static", "css", "workbench.css"), "utf8");
  for (const name of [
    "base.css",
    "drawers.css",
    "views.css",
    "topbar.css",
    "chain.css",
    "inspector.css",
    "picker.css",
    "layouts.css",
  ]) {
    assert.ok(fs.statSync(path.join(RENDERER, "static", "css", name)).isFile(), name);
    assert.ok(workbenchCss.includes(`./${name}`), name);
  }
  for (const name of [
    "shared/components/FloorPacks/ArtPacksView.tsx",
    "shared/components/FloorPacks/FloorChip.tsx",
    "shared/components/FallbackImage.tsx",
    "shared/components/StickyNote.tsx",
  ]) {
    const source = fs.readFileSync(path.join(RENDERER, name), "utf8");
    assert.match(source, /export default function /, name);
  }
  assert.ok(
    fs
      .readFileSync(path.join(RENDERER, "shared/components/FloorPacks/ArtPacksView.tsx"), "utf8")
      .includes("packsView("),
  );
  assert.ok(
    fs.readFileSync(path.join(RENDERER, "shared/components/FloorPacks/FloorChip.tsx"), "utf8").includes("chipView("),
  );
  for (const name of [
    "words.ts",
    "cells.ts",
    "connection.ts",
    "packs-view.ts",
    "chip-view.ts",
    "dom.ts",
    "art-packs.ts",
    "floor-chip.ts",
    "index.ts",
  ]) {
    const source = fs.readFileSync(path.join(RENDERER, "floor_packs", name), "utf8");
    assert.ok(!source.includes("const STYLE = `"), name);
  }
  for (const name of ["words.ts", "cells.ts", "connection.ts", "packs-view.ts", "chip-view.ts"]) {
    const source = fs.readFileSync(path.join(RENDERER, "floor_packs", name), "utf8");
    assert.ok(!source.includes('from "react"'), name);
    assert.ok(!source.includes("document."), name);
  }
  assert.ok(!fs.existsSync(path.join(RENDERER, "floor_packs.js")));
});
