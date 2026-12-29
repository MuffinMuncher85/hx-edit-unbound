# HX Edit Unbound — desktop app (Electron)

The desktop app: the Workbench editor in its own window, its own menus and file dialogs, and its local session hosts.
The default hosts are TypeScript: the offline demo when no editable Helix is on USB, and the live USB session in the
USB worker when one is. The Python backend (`../lib/legacy`) remains the oracle/reference implementation and supplies
the NAM sidecar's ML modules; the packaged app carries a Python runtime for the sidecar and oracle, so a player needs
nothing but the app and Line 6 HX Edit 3.82's catalog files. The same Electron app runs on both platforms.

With HX Edit closed and a Helix Floor on USB, the Workbench shows the unit's preset and writes edits to its edit
buffer. With HX Edit running (it holds the same USB interface) or no unit answering, the app falls back to the offline
demo session and the page's banner says why.

## Session boundary

The Electron app currently has two useful sessions and they do not offer the same commands:

|                                                                                                            | Live USB (`LiveSession`)                                                                                                                                                                                                                                                                                                           | Offline demo (`DemoSession`)                                                                           |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Edit the loaded preset (parameters, bypass, snapshots, tempo, routing, models, add/remove/move, undo/redo) | Yes, in the unit's edit buffer                                                                                                                                                                                                                                                                                                     | Yes, in memory                                                                                         |
| Save to a stored preset                                                                                    | Yes, after confirmation (flash write)                                                                                                                                                                                                                                                                                              | No                                                                                                     |
| Preset rename                                                                                              | After Save, the stored name is changed and read back                                                                                                                                                                                                                                                                               | In memory                                                                                              |
| NAM capture library / User IR slots                                                                        | Persistent library; list/read/upload/clear, content-id verification, slot-128 preview, versions                                                                                                                                                                                                                                    | In-memory sample library; `.nam` import and conversion when possible; IR slots are simulated in memory |
| Controller/footswitch assignments                                                                          | Read/edited from the unit's preset document and switch settings                                                                                                                                                                                                                                                                    | Yes, in memory                                                                                         |
| Levels                                                                                                     | Yes, when the unit and USB audio are present; scan, Apply and Undo                                                                                                                                                                                                                                                                 | No                                                                                                     |
| Optimization / version training                                                                            | Yes, after the training-tools download                                                                                                                                                                                                                                                                                             | No                                                                                                     |
| A/B Hear on this PC                                                                                        | Yes, after the training-tools download                                                                                                                                                                                                                                                                                             | No                                                                                                     |
| TONE3000 selection                                                                                         | Site's choose-tone page in the system browser, then download to the library                                                                                                                                                                                                                                                        | Same; the result is mirrored into the demo library                                                     |
| `.hlx`/`.hls`/`.hlb` and preset JSON import/export                                                         | Preset JSON export/re-import (live export carries its edit-buffer blob), demo-format JSON import for placeable models, and `.hlx` export/import via the built-in Python converter (the import uses a verified edit plan; paired-cab settings and unnamed trailing values stay at defaults); `.hls`/`.hlb` remain offline-demo only | Yes, in memory/conservative                                                                            |
| Setlists                                                                                                   | Names browsed without loading; another setlist's preset can be loaded                                                                                                                                                                                                                                                              | Demo has one list                                                                                      |
| Floor look / Art packs                                                                                     | Look settings persist and Save writes `floor-send.json`; downloads and Send/Apply use the bundled HX Unbound Floor tools submodule and report missing requirements                                                                                                                                                                 | No                                                                                                     |

The table describes the full live tools in the Python oracle (`library_backend.py`, `live_slots.py`, `live_assign.py`,
`live_levels.py`, `live_floor.py`). The default TypeScript live session implements the edit buffer, save-after-confirm,
snapshots, tempo, routing, undo/redo, setlists, preset JSON and `.hlx` import/export, controller/footswitch assignments,
TONE3000 selection, User IR slot install/preview/clear, the persistent NAM library
view/metadata/import/export/picture handling, and optimizer/version training with the training-tools download. Levels,
A/B Hear and Floor look/Art packs are not yet wired and return unavailable notices. The TypeScript demo has its in-memory library,
sidecar conversion, native containers and TONE3000 selection; it does not persist edits or run Levels/optimizer/training.
The page polls `{name: "poll"}` every 500 ms. See [../docs/FLOOR-WORKFLOW.md](../docs/FLOOR-WORKFLOW.md) and the
[manual](../docs/guide/manual-en.html) for the current boundaries.

The top-bar Save button calls the typed export action (`actions.exportPreset`), which exports preset JSON; that is also what the File menu's Ctrl/⌘+S does. The backend's confirmed `save` ask (the live flash write) is reached from the **Save** control in the **Presets** view and from **Save, then load**; do not document the top-bar button as a flash save.

## What is inside

The Electron source is organised by process: `src/main/` for the main process (`main.ts`, `bootstrap.ts`, app lifecycle under `app/`,
channel controllers in `ipc/`, process services in `services/`, and `workers/` reserved for Phase 6 Node worker threads),
`src/preload/` for the preloads and their page-host bridge, `src/renderer/` for page code and assets, and
`src/shared/` for the IPC contract both sides import. `resources/` holds the app icons, `test/` the Node suite, and
`package.json`'s `main` points at `build/main/main.js`.

Shared TypeScript options are in the root `tsconfig.base.json`; the per-process TypeScript configs, the Vitest config
and the electron-builder wrapper live under `config/`. `vite.config.ts` and `eslint.config.mjs` stay at the root so
Vite and ESLint keep their normal discovery.

JS/TS/TSX, JSON, YAML, Markdown, CSS and HTML are formatted with Prettier: run `npm run format`, or
`npm run format:check` to verify. The settings are the `prettier` block in `package.json` (120 columns, double quotes)
and `.prettierignore` lists the generated, tool-managed, retired and data-only exclusions. Python is outside Prettier.

| Part                          | Where                                                                                                                                                                                                                                                                                                                                        | What it does                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Electron main process         | `src/main/main.ts`                                                                                                                                                                                                                                                                                                                           | App lifecycle, window, backend startup, menus and the TONE3000 key window                                                                                                                                                                                                                                                                    |
| Main-process IPC              | `src/main/ipc/` (`IpcRouter`, `SessionIpcController`, `LibraryIpcController`, `PresetIpcController`, `ToneKeyIpcController`)                                                                                                                                                                                                                 | Sender-checked Workbench boot/action/live-status (`hx:boot`, `hx:command`, `hx:live-status`), choose/export/drop calls, TONE3000 key calls, and messages/page actions to the Workbench window                                                                                                                                                |
| Main-process services         | `src/main/services/` (`AppProtocolService`, `BackendProcessManager`, `ConfigStore`, `DesktopLogger`, `LibraryDialogService`, `DemoHost`, `DemoCatalogLoader`, `DemoApiService`, `LiveSessionWorkerClient`, `LiveLibraryService`, `ToneHostClient`, `DemoToneHost`, `ToneKeyStore`, `ToneLinkStore`, `PathResolver`, `paths`, `libraryFiles`) | App protocol, session hosts, local API, backend oracle supervisor, library/NAM files, TONE3000 key/link stores and OAuth host, desktop log, paths and sidecar discovery                                                                                                                                                                      |
| TypeScript demo host          | `src/main/services/` (`DemoHost`, `DemoCatalogLoader`, `DemoApiService`, `DemoToneHost`, `NativeContainerAdapter`, `UsbHardwareService`), `src/main/app/TsDemoBootstrap.ts`                                                                                                                                                                  | Offline Demo mode (selected automatically when no editable Helix is on USB): builds the catalog from HX Edit's files, wraps `DemoSessionService`, wires TONE3000, native containers and the NAM sidecar, and serves `/api/*` and `/assets/*` locally                                                                                         |
| TypeScript live host          | `src/main/app/TsLiveBootstrap.ts`, `src/main/services/LiveSessionWorkerClient.ts`, `src/main/workers/LiveSessionWorker.ts`, `LiveLibraryService.ts`                                                                                                                                                                                          | The live Floor session in the USB worker: catalog, editor, native `.hlx` and persistent NAM library ports, exposed to the local API; falls back to the demo with the live error when the interface cannot be opened                                                                                                                          |
| Main-process workers          | `src/main/workers/`                                                                                                                                                                                                                                                                                                                          | USB discovery (`usb-hardware.worker.ts`), the synchronous live session host, the blocking session-side `UsbTransferBridge` and the async libusb worker (`usb-transfer.worker.ts` sharing a `SharedArrayBuffer` handshake)                                                                                                                    |
| Renderer server and API proxy | `src/main/services/AppProtocolService.ts`                                                                                                                                                                                                                                                                                                    | Serves `hxapp://app/` from the Vite-built renderer (`build/renderer/` in a checkout, `Resources/renderer` packaged), the generated boot config, and `/api/*`/`/assets/*` from the local TypeScript API (or the explicit Python oracle)                                                                                                       |
| Preload                       | `src/preload/preload.ts`, `src/preload/key-preload.ts`, `src/preload/bridge.ts`                                                                                                                                                                                                                                                              | The typed page host (`window.hxApi`, with the legacy `window.hxWebview` alias, via `contextBridge`) using typed IPC for session boot/actions/live status, with the app dialogs and file protocol routes; the key window's narrower `window.hxToneKey` host                                                                                   |
| Shared IPC contract           | `src/shared/ipc/`, `src/shared/protocol/`, `src/shared/types/`                                                                                                                                                                                                                                                                               | Typed channel names, IPC contracts, preload API, commands, server messages and DTOs                                                                                                                                                                                                                                                          |
| Library and files             | `src/main/services/LibraryDialogService.ts`, `src/main/services/libraryFiles.ts`                                                                                                                                                                                                                                                             | App dialogs and uploads/downloads: NAM captures and folders, dropped NAM/IR files, pictures, preset JSON, HLX/HLS/HLB, capture export                                                                                                                                                                                                        |
| Backend supervisor            | `src/main/services/BackendProcessManager.ts`                                                                                                                                                                                                                                                                                                 | Starts the Python oracle backend (`workbench_demo.py`) when explicitly forced, reads its ready line, stops it cleanly                                                                                                                                                                                                                        |
| Paths and runtimes            | `src/main/services/PathResolver.ts`, `src/main/services/paths.ts`                                                                                                                                                                                                                                                                            | Finds the backend, the NAM sidecar/converter, the Python runtime and HX Edit 3.82's `res` folder (checkout and packaged)                                                                                                                                                                                                                     |
| TONE3000 key                  | `src/main/services/ToneKeyStore.ts`                                                                                                                                                                                                                                                                                                          | The saved TONE3000 Publishable Key file                                                                                                                                                                                                                                                                                                      |
| Desktop log                   | `src/main/services/DesktopLogger.ts`                                                                                                                                                                                                                                                                                                         | Writes `logs/desktop.log`, then mirrors to the terminal only as a best-effort extra                                                                                                                                                                                                                                                          |
| Live Workbench over USB       | `src/domain/backend/live/`, `src/main/workers/`, `src/main/services/LiveLibraryService.ts`; Python reference `../lib/legacy/src/floor_live.py`                                                                                                                                                                                               | The Helix's own preset in the editor (HX Edit must be closed); see the session boundary above for the wired TypeScript subset                                                                                                                                                                                                                |
| React renderer                | `src/renderer/`                                                                                                                                                                                                                                                                                                                              | React 19 TS/TSX component trees in `workbench/` and `focus/`, their contexts, hooks, shared controls/host bridge and CSS files, source HTML entries and `images/`; pure Workbench rules live in `src/domain/workbench/`; Vite builds the pages to `build/renderer/`. Python reads pictures/metadata through `../lib/legacy/src/ui_assets.py` |
| Menus                         | `src/main/app/MenuBuilder.ts`                                                                                                                                                                                                                                                                                                                | File (library files, preset JSON, Helix .hlx export, Reload From Helix Floor), Edit, Workbench (Tuner, TONE3000 key, demo preset), View, Window, Help                                                                                                                                                                                        |
| TONE3000 key window           | `src/renderer/key.html`, `src/preload/key-preload.ts`                                                                                                                                                                                                                                                                                        | Save or remove the Publishable Key; a saved key is never shown again                                                                                                                                                                                                                                                                         |
| App resources                 | `resources/`                                                                                                                                                                                                                                                                                                                                 | `icon.png` and `icon.ico`; electron-builder uses this as its build-resources folder and macOS generates `icon.icns` from the PNG                                                                                                                                                                                                             |
| Bundler                       | `../scripts/bundle-backend.py`                                                                                                                                                                                                                                                                                                               | Builds `build/backend`: Python runtime, backend `src`, `lib/nam` converter files, the `sidecar/nam` NAM sidecar, the `lib/hx-unbound-floor` tools, optional art                                                                                                                                                                              |
| Packager                      | `../scripts/build-macos.sh`, `../scripts/build-windows.py`, `../scripts/after-pack.js`                                                                                                                                                                                                                                                       | electron-builder `.dmg` on macOS and the NSIS `.exe` on Windows (ad-hoc signed on macOS when no Developer ID is set)                                                                                                                                                                                                                         |
| Legacy HX Edit views          | `src/renderer/legacy/`                                                                                                                                                                                                                                                                                                                       | Old injection-only pages kept for guard tests; never loaded by the app and excluded from Electron packaging. `src/renderer/library_card.html` is still the Python library template.                                                                                                                                                          |

The electron-builder settings live in the root `package.json` (`buildResources` is `resources`), with
`../config/electron-builder.config.cjs` supplying the
`afterPack` function. This folder's manifest keeps the app metadata, React/Vite dependencies and the local
`build`/`start`/`devtools`/`test` scripts. Root commands are documented in [../README.md](../README.md).

### Renderer

Both HTML shells name their page in `body[data-page]` and load `src/renderer/app.tsx`. It connects a single
`useHostBridge` host listener before mounting the page with a React 19.3.1 `createRoot`; there is no `flushSync`
and no module-level page initialiser. The host bridge queues preload boot messages until the mounted page registers
its receiver. `LiveBanner` is mounted from the entry when `window.__HX_BOOT__.live` is true and polls the typed
`hx:live-status` IPC call through `useLiveStatus`; `hx:boot` reloads messages after the unit changes.

- `src/renderer/shared/` holds the bridge (`host/useHostBridge.ts`, `host/useLiveStatus.ts`), value formatting and
  parameter controls (`controls/format.ts`, `controls/useParamDrag.ts`, `controls/ParamControl.tsx`), the React
  `LiveBanner`, `DemoTonePanel`, `ConfirmDialog` and `Toast`, and the `FloorPacks/` wrappers over the pure Floor pack
  view models. `format.ts` takes the catalog explicitly; `useParamDrag.ts` owns the short-lived drag value.
- `src/renderer/focus/FocusContext.tsx` is a `useReducer` context for the Focus server snapshot and UI state
  (picker, Look panel, selection tabs, Floor preview and toast). The stateful components under
  `focus/components/` are prop/context driven, with `useGearCutout` for the transparent image cutout and
  `useFocusLook` for the pure look helpers.
- `src/renderer/workbench/WorkbenchContext.tsx` owns the host server snapshot as one provider-scoped object and keeps
  the reducer's UI/view state beside it. `onServerMessage` updates that snapshot before the Workbench engine
  (`workbench/WorkbenchFacade.ts`) runs its message logic; the facade receives the same object and publishes view models into
  the context through the services under `workbench/services/`, so it has no second copy of catalog, preset, DSP, library, look, Floor, tone or pin state. The provider
  starts the engine once and supplies `dispatch`, the bridge `ask`, and the message callback.
  `WorkbenchPage` derives the `.app` frame classes from the context view, and all feature components under
  `components/{topbar,chain,inspector,picker,drawers,views}` render and command their models without DOM builders or
  dedicated React roots. The tuner overlay and library drawer drag ghost are React components; the engine only reads
  element geometry for drop targets, chain sizing and native tool-window placement. The pure layout rules stay grouped under `src/domain/workbench/`.
- `src/renderer/floor_packs/` is framework-free TypeScript. Its wording, table cells, connection sheet, view models and
  DOM builders are still concatenated into `library_card.html`'s inline script; `lib/legacy/src/nam_library.py` strips
  their type annotations when it inlines them. The React app renders `ArtPacksView` and `FloorChip` from the pure
  `packsView()` / `chipView()` models instead.
- Styles remain separate files (`focus_view.css`, `demo-tone.css`, `live-banner.css`, `floor_packs.css`).
  `workbench.css` is now a thin ordered import sheet over feature files in
  `workbench/styles/` (`base`, `drawers`, `views`, `topbar`, `chain`, `inspector`, `picker`, `layouts`); the import
  order preserves the cascade. Components use class names only. No classic helper script is loaded from either HTML
  page.

`npm run build` runs Vite (`vite.config.ts`) and writes `build/renderer/`: `workbench.html`, `focus_view.html` and
the hashed component/React bundles under `static/`. `build/renderer` is a build artifact,
not source. In a packaged app it is copied as `Resources/renderer`; Python still reads pictures from the source
`src/renderer` assets passed in `HX_EDIT_UNBOUND_RENDERER`.

### `build/backend` (packaged as `Contents/Resources/backend`)

```
build/backend/
  runtime/           python-build-standalone 3.13.7 (installed with uv) + msgpack, Pillow, pyusb,
                     libusb-package; bin/python3.13 on macOS, python.exe on Windows
  src/               lib/legacy/src: the Python modules only (workbench_demo.py, floor_live.py, …)
  lib/nam/           the 9 bundled NAM converter files; workbench_demo.py looks in lib/nam beside src/
  sidecar/nam/       the NAM stdio sidecar (server.py); it finds its modules in src/ and the converter in lib/nam
  lib/hx-unbound-floor/  the HX Unbound Floor tools submodule (helix-floor runtime, LICENSE, NOTICE)
  art/               optional picture pack (--with-art)
  manifest.json      what the bundle holds
```

## Run it from a checkout

From the repository root, `npm install` installs the Electron app's npm packages into `node_modules/` and the
backend's development requirements into the project `.venv` (`npm run setup` does the same explicitly). Then:

```bash
npm start
```

In a checkout the app uses:

- the backend sources in `../lib/legacy` — the live Python files, always (`lib/legacy/src`). The copy inside
  `build/backend` is only for the packaged app; set `HX_EDIT_UNBOUND_BACKEND="$PWD/build/backend"`
  to run that bundled layout on purpose.
- the built renderer in `build/renderer/` — `npm start` runs `npm run build` first; Electron serves it at
  `hxapp://app/`. In a packaged app the same Vite output is the `Resources/renderer` extra resource. The source
  `src/renderer/` assets are separately unpacked under `Resources/app.asar.unpacked/src/renderer` for Python's
  pictures and metadata.
- the Python in `build/backend/runtime` if bundled, else a `.venv` in the project or an existing install, else
  `python3`/`python` on `PATH` — each checked for `msgpack` and `Pillow`.
- the NAM sidecar in `sidecar/nam/server.py` (in a checkout) or `Resources/backend/sidecar/nam/server.py`
  (packaged), launched by Electron's main process with `HX_EDIT_NAM_PYTHON` (or `HX_EDIT_UNBOUND_PYTHON`) if set,
  else the resolved bundled/checkout Python, and the `lib/nam/nam2ir.py` converter path.
- HX Edit 3.82's `res` folder (usual locations, or a remembered choice); if it is not there the app asks for it once
  and remembers the answer in `~/Library/Application Support/HX Edit Unbound/desktop.json`.

The root `npm install` creates `.venv` with the backend requirements. If a Mac's `python3` has no `msgpack`/`Pillow`,
`brew install python@3.13` then rerun `npm install`, or point the app at a Python of your own:

```bash
HX_EDIT_UNBOUND_PYTHON=/path/to/python3 npm start
```

`requirements-dev.txt` also installs `pyusb` for the live Workbench; on Windows it installs `libusb-package` too.

| Environment variable         | Effect                                                                                         |
| ---------------------------- | ---------------------------------------------------------------------------------------------- |
| `HX_EDIT_UNBOUND_PYTHON`     | The Python to run the Python oracle backend or NAM sidecar with (tried first)                  |
| `HX_EDIT_UNBOUND_RESOURCES`  | HX Edit 3.82's `res` folder (wins over the saved choice)                                       |
| `HX_EDIT_UNBOUND_BACKEND`    | The backend folder to use (instead of `lib/legacy/` in a checkout, or the packaged `backend/`) |
| `HX_EDIT_UNBOUND_DEVTOOLS=1` | View → Developer Tools and Reload in a packaged build                                          |
| `HX_UNBOUND_TS_DEMO=1`       | Force the TypeScript demo host (boot config `demo: true, live: false`)                         |
| `HX_UNBOUND_TS_DEMO=0`       | Force the Python oracle backend instead of the TypeScript hosts                                |
| `HX_UNBOUND_FORCE_PYTHON=1`  | Force the Python oracle backend (equivalent to `HX_UNBOUND_TS_DEMO=0`)                         |

## Tests

```bash
npm test                                    # node:test: paths, backend, bridge, live, menus, protocol, real backend smoke
.venv/bin/python -m pytest -q               # backend API, catalog, sessions, assets and packaging tests
```

The smoke test starts `workbench_demo.py` and speaks to it over HTTP; it is skipped when this machine has no Python
with `msgpack`/`Pillow` or no HX Edit 3.82 `res` folder.

`HX_UNBOUND_TS_DEMO_SMOKE=1 HX_EDIT_RES=<res> npm test` also runs the opt-in Electron smoke for the TypeScript demo
host (Resources, a display and a rendered `build/renderer` are required); CI does not enable it.

At this checkout the suites report 78 Node tests passing with 2 skips, 342 Vitest tests and 536 Python tests passed with 17 skipped on the development Mac with HX Edit resources. Pushing a `v*` tag runs `.github/workflows/release.yml`, which calls the macOS and Windows build
workflows and publishes the `.dmg` and `.exe` on the GitHub Release. The two build workflows can also be run by hand
from the Actions tab.

## Build the self-contained macOS app

```bash
bash scripts/build-macos.sh
```

It bundles the backend and its Python runtime into `build/backend`, then writes
`dist/HX-Edit-Unbound-<version>-mac-<arch>.dmg` (the `.app` also stays in `dist/mac-<arch>/`).
Run it on the Mac whose architecture the app is for (`arm64` or `x64`; `HX_UNBOUND_ARCH=…` names it explicitly).
Options pass through to the bundler: `--skip-runtime`, `--with-art`. Rebuilding deletes managed files in
`build/backend`, so `--skip-runtime` wipes a runtime earlier runs bundled.

Needs:

- **macOS 11 or newer**, Node 22 or newer and npm (`npm install` at the repository root happens on the first build);
- **uv** for the Python runtime (`curl -LsSf https://astral.sh/uv/install.sh | sh`);
- Xcode command line tools (`codesign`) for the ad-hoc signing step;
- network access the first time (runtime, wheels, electron-builder's tools).

Without `uv` or network, `python3 scripts/bundle-backend.py --skip-runtime` bundles the app files only; the app then
runs on a Python already on the machine (see above) — still one window, no browser, no terminal.

The build ad-hoc signs the app (`scripts/after-pack.js`) so it starts on Apple Silicon and opens with the usual
"unidentified developer" right-click → Open on Intel. A Developer ID (`CSC_LINK`/`CSC_NAME`) or notarisation is the
player's own step for distribution.

### Dependencies and `npm audit`

`npm audit` reports nothing: `electron-builder@26.18.0` (and its `app-builder-lib`, `dmg-builder`,
`electron-builder-squirrel-windows`, `@electron/universal`, `node-gyp`) still asks for `minimatch@^9|^10`,
`semver@~7.7.3` and `tar@^7`, whose patched releases only exist in newer majors (`minimatch@11.0.8+`, `semver@7.8.6`,
`tar@8.1+`). `overrides` in `package.json` pins those three to the patched versions; all three keep the APIs
used (`minimatch`, `Minimatch`, `tar.extract`, `tar.create`, the `semver` 7 API), and a full `bash scripts/build-macos.sh`
runs with them. When electron-builder's own ranges move to patched versions, the `overrides` block can be dropped —
`npm audit` will say so.

## TONE3000 Publishable Key

**Workbench → TONE3000 Publishable Key…** saves the key to
`~/Library/Application Support/HX Edit NAM/tone3000-publishable-key`, or removes it. Only `t3k_pub_…` keys are
accepted, and a saved key is never shown again. It is the OAuth `client_id` for the TONE3000 select-tone flow: the
TONE3000 page opens in the default browser and the chosen compatible model is added to the NAM library. There is no
embedded TONE3000 catalogue or audio preview.

## Windows

Windows runs this Electron app too: the same Workbench and the live Workbench over USB, with the app's own Windows
Python runtime (x64).

```powershell
npm install                 # from the repository root: npm + backend dependencies
npm run dist:win            # bundles the Windows runtime, then electron-builder's NSIS installer
```

It needs Windows x64, Node.js 22+, npm, uv and a Python 3.10+ to run the bundler (`scripts/build-windows.py`, which
calls `bundle-backend.py --arch x64`). The result is `dist\HX-Edit-Unbound-<version>-win-x64.exe`.
`bundle-backend.py --skip-runtime` still exists for a build that uses a Python already on the machine. The live
Workbench over USB uses the `libusb-package` DLL bundled beside the app.

## Where things are kept

- `~/Library/Application Support/HX Edit Unbound/` — the app's own `desktop.json` (saved `res` folder) and
  `logs/desktop.log` (backend output, startup details). `%APPDATA%\HX Edit Unbound\` on Windows. `src/main/main.ts`
  writes through `src/main/services/DesktopLogger.ts`: the file record is written first, and terminal mirroring stops quietly if the
  launching terminal's stdout pipe has closed.
- `~/Library/Application Support/HX Edit NAM/` — the Python side's data folder: the saved TONE3000 Publishable Key,
  `NAM Library/` (`catalog.json` and captures), `train-venv/` for the optional optimizer tools, and the Workbench's
  converted payload/renders cache. `%LOCALAPPDATA%\HX Edit NAM\` on Windows. `src/main/main.ts` passes this folder
  as `LOCALAPPDATA` to the backend on macOS so the Python and Electron sides agree.

The live session's NAM library is persistent; its capture files and the conversions are written there. The demo's
seeded capture library and demo edits are in memory and are not written to either folder.

## How it talks to the page

`workbench.html` posts `{name, value}` messages to `window.hxApi` (the typed host; `window.hxWebview` remains an alias) and receives `{type, …}` messages back. The Electron preload exposes that host; no browser-side host is supported:

```
hxapp://app/ (build/renderer)  ⇄  window.hxApi (preload/preload.ts + bridge.ts)  ⇄  hx:boot / hx:command / hx:live-status (IPC)
                                                                                 │                         └──▶ SessionIpcController ──▶ local DemoApiService / live worker client (or the Python oracle's /api/*)
                                                                                 └── hx:choose / hx:drop-files (IPC) ──▶ LibraryIpcController ──▶ LibraryDialogService / libraryFiles.ts
```

Assets, native imports/exports and library file downloads still use the `hxapp://app` protocol's `/api/*` and
`/assets/*` routes; only session boot, page asks and live status moved to typed IPC.
External files dropped on the Captures or IRs drawer follow the same boundary: the renderer passes the dropped
`File` objects to `window.hxApi.importDrop`, the preload resolves their paths with `webUtils.getPathForFile`,
and the sender-checked `hx:drop-files` IPC call lets the main-process library service read them and POST the bytes
to `/api/library/capture` or `/api/library/ir`. The engine only receives the resulting messages.

The backend prints one ready line on stdout (`HX_EDIT_UNBOUND_READY {"url": …, "port": …, "boot": {"demo": …, "live": …}}`),
and stops by itself when its stdin closes — so it cannot outlive the app. It serves only the JSON API and HX Edit/art
assets; Electron's `src/main/services/AppProtocolService.ts` serves the static Workbench and Focus pages and the generated `/api/boot.js`.

The app chooses its session host at startup: when the USB worker (`UsbHardwareService`, using Node `usb`) sees no editable Helix on USB, it starts the TypeScript demo host without spawning Python; when an editable Helix is present, it starts the TypeScript live session in the USB worker, and falls back to the demo with the live error if the interface cannot be opened. `HX_UNBOUND_TS_DEMO=1`, `=0` or `HX_UNBOUND_FORCE_PYTHON=1` override that choice.

The TypeScript demo answers `/api/boot`, `/api/action`, `/api/config`, `/api/live`, `/api/preset`, the native/library import and export routes, and `/assets/*` in the custom-scheme handler; its TONE3000 flow uses the local OAuth host and mirrors captures into the in-memory library. The live host serves the same API surface over the USB session and its persistent library, with the not-yet-wired live tools returning notices. The main-process file commands use the same local API, so the menus keep working, and page session traffic uses the typed IPC channels above. The Python backend remains only as the explicit oracle override.

**Editor | Focus** in the Workbench's top bar opens the **Focus view** (`/focus`): Focus Mode's own page
(`focus_view.html`) in the same window and the same session — the preset, the block you picked and the undo history
are the same, and its **Editor** button comes back. The backend answers those asks (`menu` `focus`, `exit`) with
`{type: "demoNavigate", href}` and the bridge moves the window there.
