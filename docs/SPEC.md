# HX Edit Unbound — TypeScript & Clean Electron Architecture Specification

> **Document Purpose:** Records the architecture and migration plan that produced the current TypeScript runtime. The product is now one Electron app with strict TypeScript demo/live session hosts, a slim NAM/audio sidecar (`sidecar/nam/`) and the pinned HX Unbound Floor tools (`lib/hx-unbound-floor/`). The retired Python session/HTTP backend in `lib/legacy/src` is unshipped developer reference only; references to it in the plan below are historical.
>
> **Audience:** Worker agents executing individual phases/tickets. Every phase is scoped to be independently implementable, testable, and reviewable.

---

## 1. Architectural Vision & Core Principles

### 1.1 Electron Process Separation (Strict Boundary)

The application must strictly adhere to modern Electron architecture:

| Layer                  | Directory                                                | Responsibility                                                                                                                                                                                                   | Prohibited                                                                                                                                               |
| ---------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Main Process**       | `src/main/`                                              | Thin OS & hardware adapter: window lifecycle, native menus/dialogs, custom `hx-app://` protocol, filesystem I/O, USB/hardware worker supervision, Python NAM sidecar lifecycle, and sender-verified IPC routing. | UI state, React view models, business rules that belong in domain services, module-level mutable globals.                                                |
| **Preload**            | `src/preload/`                                           | Strict, typed API contract via `contextBridge.exposeInMainWorld`. Resolves OS file paths via `webUtils.getPathForFile`.                                                                                          | Business logic, DOM querying/clicking (`document.getElementById`, `#save` click hijacking), hidden HTTP `fetch()` queues, mutating `window.__*` globals. |
| **Shared Contract**    | `src/shared/`                                            | Single source of truth for IPC channel names, typed IPC request/response/event maps, domain DTOs, and discriminated union protocol messages.                                                                     | Runtime side effects, Electron/Node/DOM imports.                                                                                                         |
| **Domain Services**    | `src/domain/`                                            | Pure, testable, OOP TypeScript services implementing SOLID principles (signal chain, presets, library, levels, undo/redo, catalog, `.hlx` conversion, session state).                                            | Direct `electron`, `window`, or `document` imports. All I/O is injected via interfaces.                                                                  |
| **Renderer**           | `src/renderer/`                                          | Pure React 19 + TSX UI client. Renders typed view models, dispatches typed user intents to injected services/controllers.                                                                                        | Direct `ipcRenderer`, filesystem access, `fetch()` calls, or monolithic imperative engines.                                                              |
| **Python NAM Sidecar** | `sidecar/nam/` (evolved from `lib/legacy/` + `lib/nam/`) | Strictly scoped to PyTorch/ML NAM conversion, training/optimization, and audio rendering that cannot run natively in TypeScript.                                                                                 | HTTP asset serving, session state, preset management, USB communication, catalog parsing.                                                                |

### 1.2 OOP & SOLID Standards

All new and refactored TypeScript code must follow these rules:

- **Single Responsibility (SRP):** One class or module = one cohesive responsibility.
  - **File size target:** ≤ 250–300 lines per file (hard ceiling 350 lines).
  - **Method size target:** ≤ 35 lines per method; extract named helpers.
  - **Nesting depth:** Maximum 2 levels; use guard clauses and early returns.
- **Open/Closed (OCP):** Prefer strategy/registry patterns (e.g., `IpcController` registry, `ServerMessageHandler` map, `ISessionAdapter`) over giant `switch` statements.
- **Liskov Substitution (LSP):** `DemoSessionService` and `LiveSessionService` must honor the exact same `ISessionService` contract without throwing unexpected runtime errors.
- **Interface Segregation (ISP):** Depend on narrow interfaces (`IPresetStore`, `ISlotManager`, `IFileDialogAdapter`, `ILogger`) rather than passing a god-object `AppContext`.
- **Dependency Inversion (DIP):** High-level services depend on abstractions (`interface`). Concrete Electron, Node `fs`, USB, and HTTP adapters are wired once at the composition root (`src/main/bootstrap.ts` or `src/renderer/workbench/bootstrap.ts`).
- **TypeScript Strictness:** `strict: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`. No `any` — use `unknown` with explicit type guards or schema validation.

---

### 1.3 Current runtime status

Phase 6 is implemented. The default app starts only the TypeScript demo or live session; there is no forced-Python
mode, no Python session/HTTP backend, no backend URL and no proxy to one. The only Python processes are the slim
NAM/audio sidecar (conversion, loudness/audio, optimization, A/B rendering and training-tools management) and the
pinned Floor tool, launched on demand by the live worker under a hardware lease. A/B Hear, Levels and Floor
look/Art packs are live features; the offline demo withholds Levels and A/B Hear and keeps its in-memory library.
Helix `.hls`/`.hlb` containers remain demo-only. The standard suites are Vitest, Node and `sidecar/nam/tests`;
`lib/legacy/tests` holds only the opt-in Floor capture contract. The target size, split, coverage and verification
work is tracked in `specs/001-phase-6-completion/tasks.md`.

---

## 2. Historical codebase audit and pain points (migration start)

These were the baseline metrics and pain points at the start of the migration (excluding `src/renderer/legacy/`).
They are historical; the current tree is TypeScript with the slim sidecar:

- **`src/` total:** ~11,727 LOC across JS/JSX files.
- **`lib/legacy/src/` total:** ~19,502 LOC across 50 Python modules.

### Key Architectural Smells (addressed during the migration)

1. **Monolithic Renderer Engine (`src/renderer/workbench/engine.js` — 2,801 LOC):**
   - A single giant closure (`startWorkbenchEngine`) mixing DOM queries (`document.getElementById`), view-model building, undo/redo, rename state machines, unsaved-preset confirmation flows, layout switching, Floor Look, Levels, NAM Library, TONE3000 tray, and drag-and-drop.
2. **Oversized View Components:**
   - `src/renderer/workbench/components/views/LibraryView.jsx` (813 LOC)
   - `src/renderer/focus/components/FocusLookPanel.jsx` (246 LOC)
   - `src/renderer/workbench/components/chain/WorkbenchBoard.jsx` (225 LOC)
   - `src/renderer/workbench/components/views/LevelsView.jsx` (207 LOC)
3. **Preload Boundary Violations (`src/preload/preload.js` & `bridge.js`):**
   - `preload.js` intercepts clicks on `#save` via `document.addEventListener('click', ..., true)` and triggers `document.getElementById('tuner').click()` on menu actions.
   - `bridge.js` mixes HTTP `fetch('/api/action')` transport with IPC `invoke()`, and mutates `window.__demoState`.
4. **Main Process Global State (`src/main/main.js` — 419 LOC):**
   - Uses 9 module-level `let` singletons (`mainWindow`, `keyWindow`, `backend`, `backendUrl`, `bootConfig`, `library`, `quitting`, `stopping`, `devTools`) wired via getter closures into `registerIpc`.
5. **Packaging & Asset Constraints (Must Preserve):**
   - `src/renderer/images/**`, `real_names.csv`, and `library_card.html` remain unpacked (`asarUnpack`) as the tool
     asset root (`HX_EDIT_UNBOUND_RENDERER`); it is not a Python runtime path.
   - Vite builds the renderer to `build/renderer/` (packaged as `Resources/renderer`).
   - `src/renderer/legacy/` is excluded from packaging and can be ignored/left untouched during the `src/` refactor.

---

## 3. Target Directory Structure

```text
src/
├── shared/
│   ├── ipc/
│   │   ├── channels.ts          # IPC_CHANNELS const & channel union types
│   │   ├── contracts.ts         # IpcInvokeMap, IpcEventMap (strict request/response)
│   │   └── preload-api.ts       # WorkbenchApi & ToneKeyApi interfaces (window.hxApi / window.hxToneKey)
│   ├── protocol/
│   │   ├── commands.ts          # ClientCommand discriminated union ({ name, value })
│   │   └── messages.ts          # ServerMessage discriminated union ({ type, ... })
│   └── types/
│       ├── catalog.ts           # Catalog, ModelDef, ParameterDef
│       ├── preset.ts            # PresetState, Block, Snapshot, DspPath, Endpoint
│       ├── library.ts           # CaptureItem, IrSlot, LibraryState
│       ├── floor.ts             # FloorLookState, ArtPack, Scene
│       ├── levels.ts            # LevelsState, LevelPresetRow
│       └── tone3000.ts          # ToneTrayState, ToneKeyStatus
│
├── domain/                      # Pure TypeScript domain logic (zero Electron/DOM imports)
│   ├── workbench/
│   │   ├── chain/               # Migrated from workbench/logic/chain.js, layout.js, selection.js
│   │   ├── presets/             # Migrated from logic/setlists.js, save-state.js, names.js
│   │   ├── history/             # Migrated from logic/history.js, pending.js
│   │   ├── library/             # Migrated from logic/slots.js, notices.js
│   │   └── levels/              # Migrated from logic/levels.js
│   └── backend/                 # Phase 6: Migrated Python domain logic
│       ├── catalog/             # Helix catalog & msgpack parser
│       ├── helix/               # helix_blob, hlx_convert, hlx_models, helix_assign
│       ├── session/             # ISessionService, DemoSessionService, LiveSessionService
│       ├── ir/                  # Pure TS WAV/IR converter
│       └── tone3000/            # TONE3000 client
│
├── main/
│   ├── main.ts                  # Thin entry point: instantiates Application & starts it
│   ├── bootstrap.ts             # Composition root (DI wiring of all services & controllers)
│   ├── app/
│   │   ├── Application.ts       # Electron app lifecycle (ready, quit, activate)
│   │   ├── WindowManager.ts     # Creates/tracks WorkbenchWindow & ToneKeyWindow
│   │   └── MenuBuilder.ts       # Native application menu template
│   ├── ipc/
│   │   ├── IpcRouter.ts         # Registers controllers with sender verification
│   │   ├── LibraryIpcController.ts
│   │   ├── PresetIpcController.ts
│   │   └── ToneKeyIpcController.ts
│   ├── services/
│   │   ├── AppProtocolService.ts
│   │   ├── PythonRuntimeLocator.ts   # Finds the NAM sidecar/Floor-tool interpreter
│   │   ├── NamSidecarClient.ts       # Talks to the slim NAM/audio sidecar over stdio
│   │   ├── ConfigStore.ts
│   │   ├── DesktopLogger.ts
│   │   ├── LibraryDialogService.ts
│   │   ├── PathResolver.ts
│   │   └── ToneKeyStore.ts
│   └── workers/                 # Phase 6: Node worker_threads for USB hardware & heavy parsing
│       └── usb-hardware.worker.ts
│
├── preload/
│   ├── preload.ts               # Exposes typed WorkbenchApi via contextBridge
│   ├── key-preload.ts           # Exposes typed ToneKeyApi via contextBridge
│   └── bridge.ts                # Typed transport adapter (eventually pure IPC in Phase 6)
│
└── renderer/
    ├── app.tsx                  # Entry point mounting WorkbenchPage or FocusPage
    ├── shared/                  # Shared UI components, controls, host bridge hook
    ├── floor_packs/             # Typed art-pack view models
    ├── focus/                   # Focus Mode page, typed FocusStore, decomposed components
    └── workbench/
        ├── WorkbenchContext.tsx # Thin React provider exposing WorkbenchFacade + state
        ├── WorkbenchPage.tsx
        ├── services/            # OOP services replacing engine.js (see Phase 4)
        ├── hooks/               # Typed React hooks
        └── components/          # Pure, decomposed TSX components
```

---

## 4. Phased Implementation Plan

> **Execution Rule for Worker Agents:** Complete phases in order. Within each phase, every step must leave the build (`npm run build`), type-check (`npm run typecheck`), and test suite (`npm test` + Python `pytest`) green before moving to the next step.

---

### Phase 0: TypeScript Tooling, Build Pipeline & Test Foundation

**Goal:** Introduce TypeScript compilation for `main`, `preload`, and `renderer` without breaking existing JS files, packaging, or tests.

1. **Install Dev Dependencies:**
   - Add `typescript`, `@types/node`, `@types/react`, `@types/react-dom`, `esbuild` (or `tsup` for fast CJS/ESM bundling of `main` and `preload`), `eslint`, `@typescript-eslint/parser`, `@typescript-eslint/eslint-plugin`, and `vitest` (for fast TS unit testing of `src/domain/`, `src/main/`, and `src/renderer/`).
2. **Create TypeScript Configurations:**
   - `tsconfig.base.json`: shared strict compiler options (`strict: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`, `skipLibCheck: true`, `esModuleInterop: true`).
   - `config/tsconfig.main.json`: compiles `src/main/**`, `src/shared/**`, `src/domain/**` → `build/main/` (Node target).
   - `config/tsconfig.preload.json`: compiles `src/preload/**`, `src/shared/**` → `build/preload/` (CommonJS bundle for Electron preload sandbox compatibility).
   - `config/tsconfig.renderer.json`: `noEmit: true` (type-checking only; Vite handles bundling `src/renderer/**` → `build/renderer/`).
   - `config/tsconfig.test.json`: unit-test type-checking (`noEmit: true`).
3. **Update Build & Packaging Config:**
   - Update `package.json`:
     - Add scripts: `"typecheck"`, `"build:main"`, `"build:preload"`, `"build:renderer"`, `"build"` (runs all three), `"lint"`, `"test:unit"`.
     - During incremental migration, allow `allowJs: true` temporarily; flip to `allowJs: false` at the end of Phase 5.
     - Once `src/main/main.ts` is ready (Phase 2), point `"main": "build/main/main.js"`.
   - Update `vite.config.mjs` → `vite.config.ts` to support `.ts`/`.tsx` entries.
   - Update `config/electron-builder.config.cjs` / `package.json#build.files` to include `build/main/**/*` and `build/preload/**/*` while preserving `asarUnpack` for `src/renderer/images/**` and `extraResources` for `build/renderer` and `build/backend`.
4. **Acceptance Criteria:**
   - `npm run typecheck`, `npm run build`, and `npm test` all pass with zero errors.

---

### Phase 1: Shared Contracts & Domain DTOs (`src/shared/`)

**Goal:** Establish the strongly typed contract between Main, Preload, Renderer, and Backend.

1. **IPC Contract (`src/shared/ipc/`):**
   - Migrate `src/shared/ipc.js` → `src/shared/ipc/channels.ts`.
   - Define `IpcInvokeMap` mapping every `ipcMain.handle` channel (`hx:choose`, `hx:drop-files`, `hx:save-preset`, `hx:key-status`, `hx:key-save`, `hx:key-remove`, `hx:key-close`) to exact `{ request: ...; response: ... }` types.
   - Define `IpcEventMap` mapping every `webContents.send` channel (`hx:messages`, `hx:action`) to exact payload types.
   - Define `WorkbenchApi` and `ToneKeyApi` in `src/shared/ipc/preload-api.ts` and declare `Window` augmentation (`declare global { interface Window { hxWebview?: WorkbenchApi; hxToneKey?: ToneKeyApi; __HX_BOOT__?: BootConfig; } }`).
2. **Protocol Messages (`src/shared/protocol/`):**
   - Define `ServerMessage` discriminated union covering all backend message types (`catalog`, `state`, `dsp`, `dspCosts`, `look`, `floor`, `library`, `session`, `tone`, `notice`, `options`, `pins`, `usage`, `previews`, `shown`, `demoNavigate`).
   - Define `ClientCommand` discriminated union covering all renderer asks (`select`, `set`, `model`, `add`, `remove`, `move`, `capture`, `snapshot`, `preset`, `setlist`, `undo`, `redo`, `save`, `reload`, `clear`, `choose`, `assign`, `poll`, etc.).
3. **Domain DTOs (`src/shared/types/`):**
   - Define clean interfaces for `Catalog`, `PresetState`, `Block`, `Snapshot`, `LibraryState`, `IrSlot`, `FloorLookState`, `LevelsState`, `ToneTrayState`.
4. **Acceptance Criteria:**
   - Zero `any` in `src/shared/`.
   - All existing JS callers remain compatible via compiled output until migrated.

---

### Phase 2: Main Process OOP Refactor (`src/main/`)

**Goal:** Refactor `src/main/` into a thin, DI-wired OS/hardware adapter with zero module-level mutable globals.

1. **Migrate Services to OOP Classes with Interfaces (`src/main/services/`):**
   - `DesktopLogger` (`ILogger`) ← `desktop-log.js`
   - `ConfigStore` (`IConfigStore`) ← config read/atomic-write extracted from `main.js`
   - `PathResolver` (`IPathResolver`) ← `paths.js`
   - `AppProtocolService` ← `app-protocol.js`
   - `NamSidecarClient` + `PythonRuntimeLocator` for the slim NAM/audio sidecar; the retired
     `BackendProcessManager` was removed in Phase 6F and must not be restored.
   - `LibraryDialogService` (`ILibraryDialogService`) ← `library.js`
   - `ToneKeyStore` (`IToneKeyStore`) ← `live.js`
2. **Extract Window & Menu Management (`src/main/app/`):**
   - `WindowManager`: encapsulates `BrowserWindow` creation, lifecycle, icon loading, and `sendMessages`/`sendPageAction` methods.
   - `MenuBuilder`: converts `menu.js` into a typed class taking an `IMenuActions` interface.
   - `Application`: orchestrates startup (`ensureResources`, session host startup, protocol registration, window creation) and graceful shutdown.
3. **Modularize IPC (`src/main/ipc/`):**
   - `IpcRouter`: validates sender (`event.sender === targetWindow.webContents`) and binds typed `IpcInvokeMap` handlers.
   - Split handlers into `LibraryIpcController`, `PresetIpcController`, and `ToneKeyIpcController`.
4. **Composition Root (`src/main/bootstrap.ts` & `src/main/main.ts`):**
   - `bootstrap.ts` constructs all concrete adapters and injects them into `Application`.
   - `main.ts` is ≤ 20 lines: calls `bootstrap().start()`.
5. **Acceptance Criteria:**
   - All `src/main/` files are `.ts`, ≤ 250 lines each.
   - Unit tests cover `ConfigStore`, `PathResolver`, `AppProtocolService`, `LibraryDialogService`, `ToneKeyStore`, and `IpcRouter` with mocked Electron dependencies.
   - Existing `test/*.test.js` pass (updated where paths/exports changed).

---

### Phase 3: Preload Strict API Contract (`src/preload/`)

**Goal:** Make Preload a pure, strict, typed API boundary with zero DOM manipulation.

1. **Migrate `preload.js`, `key-preload.js`, and `bridge.js` to TypeScript:**
   - Implement `WorkbenchApi` and `ToneKeyApi` using `IPC_CHANNELS` and `IpcInvokeMap`.
   - Keep `webUtils.getPathForFile` inside `preload.ts` for drag-and-drop file resolution.
2. **Eliminate DOM Coupling in Preload:**
   - **Remove** `document.addEventListener('click', ...)` for `#save` in `preload.ts`. Instead, expose `exportPreset(): Promise<ServerMessage[]>` on `WorkbenchApi` and have the React top-bar Save button call it directly.
   - **Remove** `document.getElementById('tuner').click()` in `preload.ts`. Instead, expose `onMenuAction(cb: (action: MenuAction) => void): () => void` on `WorkbenchApi` so the Renderer handles `tuner`, `nextPreset`, and `reloadFloor` declaratively.
   - **Remove** `window.__demoState = data.state` mutation in `bridge.ts` (expose a read-only debug accessor only if tests require it).
3. **Acceptance Criteria:**
   - Preload contains zero `document.getElementById` or `document.addEventListener('click')` calls.
   - `src/preload/` compiles cleanly with `config/tsconfig.preload.json`.

---

### Phase 4: Decompose `engine.js` into Pure OOP Domain Services

**Goal:** Eliminate the 2,801-line `src/renderer/workbench/engine.js` monolith by migrating `logic/*.js` to `src/domain/workbench/` and replacing `engine.js` with cohesive, unit-testable OOP services.

1. **Step 4.1 — Migrate Pure Logic Modules (`src/renderer/workbench/logic/*.js` → `src/domain/workbench/`):**
   - Convert all 12 files (`chain.js`, `history.js`, `layout.js`, `levels.js`, `names.js`, `notices.js`, `pending.js`, `save-state.js`, `selection.js`, `setlists.js`, `slots.js`, `index.js`) to strict TypeScript.
   - Write comprehensive unit tests for every module before modifying `engine.js`.
2. **Step 4.2 — Extract Cohesive OOP Services (`src/renderer/workbench/services/`):**
   Each service takes narrow interfaces (`ICommandBus`, `IServerStateReader`, `IUiDispatcher`) via constructor injection and is ≤ 250 lines:
   - `ServerSnapshotStore`: ingests `ServerMessage`, maintains typed server state, notifies subscribers.
   - `ChainService`: signal chain view model, block selection, DSP fit checks, chain drag/drop commands.
   - `InspectorService`: selected block controls, model/capture picker state & click rules, endpoint picker.
   - `PresetNavigationService`: preset/setlist browsing, pins, inline preset & snapshot renaming, unsaved-changes leave/save flow.
   - `HistoryService`: undo/redo command dispatch and settling state.
   - `LayoutViewService`: 3 layouts (`stage`, `classic`, etc.), rail, drawers, half-tool vs. full-view state machine, stage scene view model.
   - `FloorLookService`: block/preset scene selection and Art Packs state.
   - `LevelsService`: loudness leveling workflow, signal/estimate calculations, offset updates.
   - `LibraryService`: NAM library rows, User IR slot facts, picture picker, drag-drop import & right-click delete.
   - `Tone3000Service`: TONE3000 tray view model and open/download actions.
3. **Step 4.3 — Wire `WorkbenchFacade` & `WorkbenchContext.tsx`:**
   - `WorkbenchFacade` composes the 10 services and exposes a clean, typed API to React components.
   - Delete `src/renderer/workbench/engine.js` once all responsibilities are migrated and verified.
4. **Acceptance Criteria:**
   - `engine.js` is deleted.
   - Every replacement service is ≤ 250 lines, has zero `document`/`window` references, and has dedicated unit tests.

---

### Phase 5: Renderer UI Migration to TSX (`src/renderer/`)

**Goal:** Convert all React components and hooks to strict TSX/TS and decompose oversized views into pure UI components.

1. **Shared Layer (`src/renderer/shared/` & `src/renderer/floor_packs/`):**
   - Convert `useHostBridge.js`, `useLiveStatus.js`, `format.js`, `useParamDrag.js`, `ParamControl.jsx`, `ConfirmDialog.jsx`, `LiveBanner.jsx`, `Toast.jsx`, `StickyNote.jsx`, `FallbackImage.jsx`, `DemoTonePanel.jsx`, and `FloorPacks/*` to `.ts`/`.tsx`.
2. **Focus Page (`src/renderer/focus/`):**
   - Convert `FocusContext.jsx`, `FocusPage.jsx`, hooks, and all 7 components to `.ts`/`.tsx`.
   - Decompose `FocusLookPanel.jsx` (246 LOC) into `FocusLookTabs.tsx`, `SceneGrid.tsx`, and `LookPartSelector.tsx`.
3. **Workbench Components (`src/renderer/workbench/`):**
   - Convert `topbar/`, `chain/`, `drawers/`, `inspector/`, `picker/`, `views/`, `hooks/`, and `tuner-audio.js` to `.ts`/`.tsx`.
   - **Decompose `LibraryView.jsx` (813 LOC)** into:
     - `LibraryView.tsx` (layout shell & tab switcher)
     - `LibraryToolbar.tsx` (search, filters, import actions)
     - `CaptureTable.tsx` / `CaptureRow.tsx`
     - `IrSlotTable.tsx` / `IrSlotRow.tsx`
     - `OptimizeAbPanel.tsx` (A/B Hear & optimization controls)
   - Decompose `WorkbenchBoard.jsx` (225 LOC) and `LevelsView.jsx` (207 LOC) into focused sub-components.
4. **Flip TypeScript to Strict-Only:**
   - Set `"allowJs": false` across all `tsconfig.*.json` files (the root base and the process/test configs under `config/`).
   - Verify zero `.js`/`.jsx` files remain in `src/` (excluding `src/renderer/legacy/`).
5. **Acceptance Criteria:**
   - `npm run typecheck`, `npm run build`, `npm test`, and Electron UI smoke tests all pass.

---

### Phase 6: Migrating `lib/legacy/` to Pure TypeScript + PyTorch Sidecar

**Goal (completed):** Replace the 19,502-line Python backend with pure TypeScript services in Main/Worker threads,
leaving only the slim NAM/audio sidecar plus the pinned Floor tool. The default app now runs TypeScript demo/live
hosts; `lib/legacy/src` is unshipped developer reference only.

#### 6.1 Module Classification Matrix

| Python Modules at migration start (`lib/legacy/src/`)                                                                                                                                                                              | Target                                                                           | Strategy / Notes                                                                                                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `helix_catalog.py`, `hx_resources.py`, `nam_catalog.py`, `dsp_costs.py`, `ui_assets.py`                                                                                                                                            | **Pure TypeScript** (`src/domain/backend/catalog/`)                              | Parse `HelixModelDefs.bin`, `HX_ModelCatalog.bin` (msgpack w/ NUL-terminated keys) and `HelixControls.json` using `@msgpack/msgpack`.                                                                      |
| `helix_blob.py`, `hlx_convert.py`, `hlx_models.py`, `helix_assign.py`                                                                                                                                                              | **Pure TypeScript** (`src/domain/backend/helix/`)                                | Pure binary/JSON transformations; ideal for port + golden-file parity tests against Python outputs.                                                                                                        |
| `session_base.py`, `demo_session.py`, `workbench.py`, `focus_view.py`, `tone_session.py`, `atomic_write.py`                                                                                                                        | **Pure TypeScript** (`src/domain/backend/session/`)                              | Implement `ISessionService` + `DemoSessionService`.                                                                                                                                                        |
| `ir_wav.py`                                                                                                                                                                                                                        | **Pure TypeScript** (`src/domain/backend/ir/`)                                   | Pure RIFF/WAV header parsing, PCM float/int conversion, resampling.                                                                                                                                        |
| `tone3000.py`, `nam_library.py`, `library_backend.py`, `nam_inventory.py`, `nam_modes.py`, `nam_navigation.py`                                                                                                                     | **Pure TypeScript** (`src/domain/backend/library/` & `tone3000/`)                | Standard Node `fetch`, `fs`, and JSON metadata management.                                                                                                                                                 |
| `floor_usb.py`, `floor_live.py`, `floor_inventory.py`, `floor_memory.py`, `floor_store.py`, `floor_firmware.py`, `floor_capture.py`, `floor_send.py`, `live_slots.py`, `live_assign.py`, `live_floor.py`                           | **Pure TypeScript in Worker Thread** (`src/main/workers/usb-hardware.worker.ts`) | Use Node `usb` (libusb) in a dedicated `worker_threads` worker so USB MessagePort I/O never blocks Electron's Main process. Implement `LiveSessionService` (`ISessionService`).                            |
| `http_server.py`, `workbench_demo.py`                                                                                                                                                                                              | **Retire**                                                                       | Once sessions run in Main/Worker threads, Renderer communicates over typed Electron IPC (`hx:command` / `hx:messages`) instead of localhost HTTP.                                                          |
| `lib/nam/*` (`nam2ir.py`, `nam_lite.py`, `nam_pack.py`, `sasm.py`, `ssim.py`), `nam_convert.py`, `nam_optimize.py`, `nam_ab.py`, `nam_ab_render.py`, `nam_level.py`, `nam_level_flow.py`, `nam_level_measure.py`, `live_levels.py` | **Python PyTorch Sidecar** (`sidecar/nam/`)                                      | Keep only PyTorch/NumPy/SciPy ML conversion, training, A/B rendering, and loudness measurement. Wrap in a minimal newline-delimited JSON-RPC stdio server invoked by `NamSidecarClient` (`INamProcessor`). |

#### 6.2 Strangler-Fig Migration Order

1. **6A — Define `INamProcessor` & `ISessionService` interfaces** in `src/domain/backend/`.
2. **6B — Port Catalog + `.hlx` + WAV/IR** to TypeScript with byte-for-byte parity tests against Python fixtures.
3. **6C — Port `DemoSessionService` + `LibraryRepository` + `Tone3000Client`** to TypeScript; switch Demo mode to run 100% in TypeScript (no Python process spawned in Demo mode).
4. **6D — Extract `sidecar/nam/`** JSON-RPC stdio worker for PyTorch NAM conversion/optimization/rendering; wire `NamSidecarClient` in Main.
5. **6E — Port USB Hardware (`floor_usb` + `LiveSessionService`)** into `src/main/workers/usb-hardware.worker.ts`; validate against hardware/mock USB transport.
6. **6F — Retire `http_server.py`** and switch `src/preload/bridge.ts` from localhost HTTP `fetch` to pure Electron
   IPC. Done: there is no Python session/HTTP backend or backend URL in the current runtime.

---

## 5. Testing & Regression Strategy

To prevent regressions across every phase:

1. **Domain & Logic Unit Tests (`vitest`):**
   - Run in Node with zero Electron/DOM overhead.
   - Cover 100% of `src/domain/workbench/**` and all Phase 4 OOP services (`ChainService`, `PresetNavigationService`, `LibraryService`, etc.).
2. **Main & IPC Contract Tests:**
   - Test `IpcRouter` sender verification, `PathResolver`, `AppProtocolService` path-traversal rejection, `ConfigStore` atomic writes, and `LibraryDialogService` with injected mocks.
3. **Legacy Guard Test Transition:**
   - `lib/legacy/tests/test_workbench*.py` and `test/*.test.js` currently contain source-text assertions against `.js`/`.jsx` files.
   - **Rule for Worker Agents:** When moving or refactoring a file covered by a source-text guard, replace the brittle string-match guard with a behavioral unit/integration test (or update the path/assertion in the same commit) so CI stays green.
4. **Electron UI Smoke Tests:**
   - Launch the built Electron app against an isolated `XDG_CONFIG_HOME` / `LOCALAPPDATA` with `HX_EDIT_UNBOUND_RESOURCES` (skipped gracefully when HX Edit resources are absent in CI).
   - Verify: Workbench & Focus pages boot with zero console errors, logo/layout menu renders, drawers open, file drag-and-drop imports work, and right-click delete works.

---

## 6. Worker Agent Handoff Checklist

Every PR / task executed from this spec must satisfy:

- [ ] **Scope:** Touches only the assigned phase/module; no drive-by refactors outside scope.
- [ ] **SOLID & Readability:** No file > 350 LOC, no method > 35 LOC, max nesting depth 2, zero `any`.
- [ ] **Electron Boundary:** No `electron`/`fs` in `src/renderer/` or `src/domain/`; no DOM queries in `src/preload/`; no business logic in `src/main/`.
- [ ] **Verification:** `npm run typecheck`, `npm run lint`, `npm run build`, `npm test`, and relevant `pytest` suites all pass.
- [ ] **Data Safety:** Tests never read or write real user data (`~/HX Edit NAM`, `~/Library/Application Support/HX Edit NAM`, `%LOCALAPPDATA%`).
