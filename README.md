# HX Edit Unbound

**A standalone Workbench editor for the Line 6 Helix Floor, built with Electron and a small Python NAM sidecar.**

**Part of [HX Unbound](https://github.com/Suddl3/hx-unbound).**

<p align="center">
  <img src="docs/screenshots/hx-edit-unbound-icon.png" alt="HX Edit Unbound icon" width="96">
</p>

HX Edit Unbound edits the preset that is on a Helix Floor over USB, without starting, patching or injecting into
Line 6 HX Edit. It provides a signal-chain editor, block picker, parameter controls, snapshots, routing changes,
undo/redo, Focus view, a DSP display and a built-in tuner. With no unit available it opens a clearly labelled,
in-memory demo.

![HX Edit Unbound: the Workbench on a full preset, picking a NAM capture for a new block](docs/screenshots/picker-showcase.png)
<p align="center"><em>The Workbench on a full preset, picking a NAM capture for a new block.</em></p>

The app is one Electron frontend with TypeScript demo/live session hosts on Windows, macOS and Linux. Packaged builds
carry their own Python runtime for the NAM sidecar and the pinned HX Unbound Floor tools, so installing the app does
not require Python or Node.js. The optional TONE3000 selection opens its page in the system browser. HX Edit 3.82 is
needed once as the source of Line 6's local model catalog: the app copies the allowlisted metadata into its own
per-user store, and the original folder can then be removed. The old Python session/HTTP backend is not part of the
supported runtime; its source remains as an unshipped developer reference only.

> **Unofficial and experimental.** HX Edit Unbound is not affiliated with, endorsed by, or supported by Line 6 or
> Yamaha Guitar Group. Installing modified firmware is at your own risk and may void your warranty. No firmware,
> installers, or personal API keys are distributed in this repository.

> **Test status.** macOS 11 or newer, 64-bit Windows 10/11 and Linux x64 (glibc) are supported build targets. CI
> builds all three platforms' packages, and the Linux x64 package also runs a packaged-app catalog smoke test. Hardware
> validation has used a Helix Floor with HX Unbound Floor firmware and HX Edit 3.82's catalog; stock firmware, a
> Helix LT and other firmware builds are not validated by this repository's tests. The offline demo needs no hardware.

## What the current build does

- **Live Workbench over USB** — with a Helix Floor connected and HX Edit closed, opens the preset on the unit and
  edits its edit buffer: block parameters, bypass, mono/stereo versions, models, add/remove/move, tempo, snapshots,
  routing, setlist browsing, preset loading and undo/redo. The **Presets view's Save** is a separately confirmed flash write. A
  five-second check follows preset switches and knob moves made on the Floor itself.
- **Offline demo** — with no unit, or while HX Edit holds the USB interface, opens an in-memory preset and states why
  in the banner. The demo also carries a temporary NAM capture library, NAM import and Helix/preset-JSON file tools.
- **NAM library and the 128 User IR slots** — the live session reads the Floor's slot list and content ids, uploads,
  previews in slot 128, clears, and verifies slots; the NAM library on this PC is persistent. Capture and version
  actions work from the library's Library and Floor slots pages. Dropping `.nam` captures or `.wav` IRs on the
  Workbench drawers uploads them to a free slot, and right-clicking a drawer row offers Delete to clear that slot.
- **Controller and footswitch assignments** — reads and edits a block's controllers, travel, MIDI CC, bypass
  footswitch, label, colour and momentary setting from the unit's assignment tables.
- **Levels** — scans the loaded setlist's presets and snapshots through USB audio and applies output-Level trims with
  Undo. A scan restores the previous routing and snapshot. It refuses a preset whose lane B has its own output,
  because that cannot be measured through output A. Apply across several presets confirms that it saves them; Undo
  writes the previous values back and saves again when needed. Live only.
- **Optimization and A/B** — makes Pedal, Light 16 and Light 14 versions behind the one-time training-tools download
  and plays a loudness-matched original/version pair on the PC.
- **TONE3000** — opens TONE3000's own choose-tone page in the system browser, then downloads the first compatible A2
  model into the NAM library.
- **Preset name and session files** — after a live Save, the stored preset can be renamed from the top bar; the
  top-bar Save shortcut exports the live preset (with its edit-buffer blob) as preset JSON and that export can be
  loaded back into the live edit buffer. Demo-format preset JSON also loads live (for the model kinds the live
  session can place).
- **Helix `.hlx` files** — File → Export Helix File writes a real HX Edit `.hlx` preset document from the live
  preset. Importing a `.hlx` clears the old blocks and applies the file as model, parameter and bypass edits through
  the unit's own editing commands; it verifies the read-back and restores the previous edit buffer if a step is
  refused. A paired cab starts from its default settings, and parameter values the catalog cannot name stay at the
  unit's defaults; the import notice reports both limits. The live preset's snapshot values, endpoints and
  assignments are kept, so old snapshot and controller recordings can still affect the new blocks; review them
  before saving. The converter is TypeScript and uses HX Edit's `.models` / `HX_ModelCatalog.json` metadata.
  `.hls` and `.hlb` containers remain offline-demo commands.
- **Floor look and Art packs** — look choices persist on this PC. Save for the Floor, Send to Floor and Apply now run
  through the pinned HX Unbound Floor tools (the `lib/hx-unbound-floor` submodule) while the app stays open; the live
  hardware session is leased, released to the tool and recreated afterwards. Art-pack downloads and the Floor's
  readiness use the bundled tools and the firmware developer file; when either is missing the page reports exactly
  what is missing.
- **Workbench editing** — three layouts (**Workbench**, **Classic+**, **Rig on stage**), the block picker, block
  controls, snapshots, tempo, routing, undo/redo and a DSP display.
- **DSP display and window identity** — the DSP figures are a local estimate from the managed HX Edit catalog, not the
  Floor's own live DSP reading; the picker disables a model it judges not to fit. The window is titled **HX Edit
  Unbound** and uses its own icon.
- **Focus view** — a larger view of the selected block in the same session, with an **Editor** button back.
- **Tuner** — listens to a microphone or a PC-visible Helix USB audio input and shows note and cents.
- **TONE3000 Publishable Key** — saved or removed from the Workbench menu; it is the OAuth client id for the TONE3000
  selection flow. A saved key is never shown again.

### Current limits

Live Helix `.hls`/`.hlb` containers remain demo-only; live JSON export/import (both live and demo formats), `.hlx`
export/import, preset rename and setlist browsing/loading work. Floor Art packs still need the firmware developer file.
The TONE3000 flow uses TONE3000's page in the system browser rather than an embedded catalogue or audition. The offline
demo keeps its in-memory library and preset; it does not run the live IR slot scan, Levels or the optimizer/training
jobs (a TONE3000 selection is mirrored into the demo library), and it withholds A/B Hear with an explanation. Live
optimizer/version training, the training-tools download, A/B Hear and Levels work over the NAM sidecar and USB; A/B
Hear plays on PC output and refuses a known Floor output. The live session's add/replace supports amp, preamp, delay
and reverb model kinds; other block kinds already in the preset can still be edited, moved or removed. The upstream
editor's optional **Real gear names** display and `custom-names.csv` override are not implemented in this Electron
build; the Workbench shows the names from the managed HX Edit catalog.

See the [user manual](docs/guide/manual-en.html#limitations) for the full list and the
[live workflow](docs/FLOOR-WORKFLOW.md#what-the-live-session-still-does-not-do) for exactly what the USB session does.
These limits are documented as current behaviour, not planned features.

## Firmware and capture store

| Needs HX Unbound Floor firmware                                                                                   | Should work on stock firmware (not validated here)                              |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| NAM blocks, the NAM library and the capture store, TONE3000 selection and previews, capture pictures on the Floor | The three layouts, editing stock blocks, Focus view, Levels and the DSP display |

On a stock Floor, do not add a NAM block: stock firmware has none. The target pairing is a Helix Floor with HX Unbound
Floor firmware and HX Edit 3.82's catalog. A Helix LT and other firmware builds are not validated by this repository's
tests. Flashing modified firmware is at your own risk.

When the connected HX Unbound Floor firmware has the NAM capture store, **Put on Floor** stores a capture there:
compatible Lite versions share a store number and NAM Full uses its own. Firmware without the store keeps using the
128 User IR slots. The app reads the Floor's declared capabilities when it connects and chooses the path; the
[live workflow](docs/FLOOR-WORKFLOW.md#nam-library-and-the-128-user-ir-slots) explains the choices. A preview uses User
IR slot 128 on IR firmware — do not keep your own IR there — or a temporary capture-store number on store-capable
firmware.

## Screenshots

![The Workbench, labeled: tools on the left, the chain across the top, the selected block and its controls below](docs/screenshots/workbench-labeled.png)
<p align="center"><em>The Workbench, labeled: tools on the left, the chain across the top, the selected block and its controls below.</em></p>

|                                                                                                                                   |                                                       |
| --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| **Workbench** (the default): a rail of tools, the chain large, the selected block's controls underneath.                          | ![Workbench](docs/screenshots/layout-workbench.png)   |
| **Classic+**: HX Edit's own arrangement in the new look, with the preset list on the left and the model list beside the controls. | ![Classic+](docs/screenshots/layout-classic-plus.png) |
| **Rig on stage**: your gear standing in a scene, as Focus view shows it, with the controls docked below.                          | ![Rig on stage](docs/screenshots/layout-stage.jpg)    |

![Rig on stage in the desert scene](docs/screenshots/stage-desert.jpg)
<p align="center"><em>Rig on stage with a full preset.</em></p>

![The block picker](docs/screenshots/picker.png)
<p align="center"><em>The block picker, with the NAM library as its own category.</em></p>

![The NAM library](docs/screenshots/library.png)
<p align="center"><em>The NAM library: each capture with its gear picture, the slot it is in, and what it is.</em></p>

![Focus view](docs/screenshots/focus-mode.jpg)
<p align="center"><em>Focus view: one block, large, in its scene, with its own controls.</em></p>

![Levels](docs/screenshots/levels.png)
<p align="center"><em>Levels after a scan: each snapshot measured, with the suggested change.</em></p>

## Requirements

| Requirement                                    | Needed for                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------- |
| **Node.js 22 or newer** and **npm**            | Installing dependencies and running/building the app                |
| **Python 3.10 or newer**                       | Development setup for the NAM sidecar; not needed by a packaged app |
| **Git**                                        | Cloning the repository and initializing the Floor tools submodule   |
| **HX Edit 3.82** (one-time import source)      | A local resource folder to copy the managed model catalog from      |
| **uv**                                         | Building the packaged app and its bundled Python runtime only       |
| **Xcode command line tools**                   | Building on macOS (for ad-hoc signing)                              |
| **Windows x64**                                | Running and building the Windows installer                          |
| **Linux x64** (glibc)                          | Running the AppImage/.deb and building the Linux packages           |
| **Helix Floor** with HX Unbound Floor firmware | Live editing and NAM blocks; optional for the demo                  |

HX Edit 3.82 is a one-time data source: on first run the app asks for its resource (`res`) folder, validates and
copies the allowlisted reference files into the application-owned catalog below Electron's per-user data folder.
After that the app reads only the managed copy, so HX Edit or the source folder can be moved or deleted. Existing
setups are offered a one-time migration; **Not Now** keeps the remembered source working. Workbench ▸ **Catalog…**
shows the active profile and per-capability readiness (Core, Live, `.hlx`, Floor Art) and offers an import or repair.
Close HX Edit while using the live USB Workbench, because it holds the same USB interface. The exact accepted files
and store layout are listed in [HX Edit dependencies](docs/DEPENDENCY.md).

## Get started from a checkout

Install Node.js 22 or newer (which includes npm), Python 3.10 or newer with its `venv` module, and Git. Then, from
the repository root:

```bash
git clone https://github.com/larry-lw-chan/HX-Unbound-Electron.git
cd HX-Unbound-Electron
npm install
npm start
```

The command is `npm install`, not `npm run install`. It installs the app's npm packages, initializes the
`lib/hx-unbound-floor` submodule and creates the NAM sidecar's `.venv`. `npm start` builds the main process, preload
and renderer, then launches Electron. `uv` is not needed for this developer setup: only the packaged-app builds use
it to download a standalone Python runtime.

## Install dependencies

From the repository root:

```bash
npm install
```

This installs both halves:

- the Electron app's npm dependencies into `node_modules/`;
- the NAM sidecar's development dependencies from `sidecar/nam/requirements-dev.txt` into the project `.venv/`.

The root `postinstall` runs [`scripts/setup-dependencies.mjs`](scripts/setup-dependencies.mjs) and creates `.venv`
with the available `python3`/`python`. To rerun it explicitly:

```bash
npm run setup
```

To install only one side:

```bash
npm run install:frontend
npm run install:backend
```

The first install needs network access. `node_modules/`, `.venv/` and the generated backend bundle are
development artefacts and are not committed.

## Run the project

```bash
npm start
```

The default session hosts are TypeScript: the offline demo when no editable Helix is on USB, and the live USB session
in a worker when one is. `HX_UNBOUND_TS_DEMO=1` forces the demo; there is no forced-Python host. The renderer is React
19: its source is in `src/renderer/` and Vite builds it into `build/renderer/`; `npm start` and the desktop build
scripts build it first. Electron serves that built renderer on its `hxapp://app/` protocol; session boot, page asks and
live status use typed IPC, while file routes and assets stay on the protocol. The NAM sidecar runs conversion,
optimization, rendering and loudness measurement in Python; the pinned Floor tools run the actual Floor picture
transfers. The bundled Python runtime is resolved by `PythonRuntimeLocator` from `HX_EDIT_NAM_PYTHON`/
`HX_EDIT_UNBOUND_PYTHON`, the bundled runtime or the checkout `.venv`; it never searches `PATH`.

Electron's own code is split by process: `src/main/` (main process entry, with IPC handlers in `ipc/` and
services in `services/`), `src/preload/` (preloads and
their page host), `src/renderer/` (the pages and their assets) and `src/shared/` (the IPC contract
both sides import). The app icons live in `resources/`; `package.json` starts
`build/main/main.js`.

- With **no Helix** connected, the app opens its in-memory demo preset.
- With a **Helix Floor on USB**, close HX Edit first, then start the app. The banner should name the unit and the
  loaded preset; ordinary edits go to the edit buffer, and the Presets view's save is a separate confirmed flash
  write. In this build the top-bar **Save** button and Ctrl/⌘+S are wired to preset-JSON export instead.
- With **HX Edit running**, the app falls back to the demo and explains why in its banner.
- On first run, choose your HX Edit 3.82 `res` folder in the import dialog. The catalog is copied into the managed
  per-user store; later startups do not ask for a location. **Workbench ▸ Catalog…** reports readiness and can import
  or repair from another source folder.

The default live link uses Node `usb` (libusb) in a worker. HX Edit Unbound recognises Helix Floor and Helix LT USB
product IDs, but the validated pairing is a Floor with HX Unbound Floor firmware.

Tests:

```bash
npm test                                # Node tests (Electron smokes need a display; synthetic catalog data only)
npm run test:unit                       # Vitest unit tests
npm run test:coverage                   # V8 coverage for the workbench domain and renderer services
npm run audit:shape                     # 350/250-line, 35-line method and nesting audit
npm run format:check                    # Prettier code-style check
.venv/bin/python -m pytest -q           # slim NAM sidecar pytest
```

On Windows the interpreter is `.venv\Scripts\python.exe`.

## Where your data lives

| Data                                  | macOS                                            | Windows                       | Linux                        |
| ------------------------------------- | ------------------------------------------------ | ----------------------------- | ---------------------------- |
| App settings, log and managed catalog | `~/Library/Application Support/HX Edit Unbound/` | `%APPDATA%\HX Edit Unbound\`  | `~/.config/HX Edit Unbound/` |
| Shared player data                    | `~/Library/Application Support/HX Edit NAM/`     | `%LOCALAPPDATA%\HX Edit NAM\` | `~/HX Edit NAM/`             |

The app settings folder holds `desktop.json` (the remembered HX Edit `res` folder), `catalog/` (the managed catalog)
and `logs/desktop.log`. The shared folder holds the persistent NAM library (`NAM Library/`), the optional optimizer
Python (`train-venv/`), converted payloads and A/B renders (`workbench/`), Floor look settings (`settings.json`),
Levels preferences (`workbench-prefs.json`) and the optional TONE3000 Publishable Key. The offline demo's library and
preset are in memory only.

## Build the desktop app with npm

The macOS, Windows and Linux build commands bundle the NAM sidecar, the NAM converter, the pinned HX Unbound Floor
tools, their dependencies and a standalone Python runtime. The result does not need Python or Node.js on the player's
machine and contains no Python session/HTTP tree. The `.hlx` converter is TypeScript, so building does not need Rust
or cargo.

### macOS

Requires macOS 11 or newer, Node.js 22+, npm, `uv`, the Xcode command line tools, and network access on the first
build.

```bash
npm install
npm run dist:mac
```

This produces `dist/HX-Edit-Unbound-<version>-mac-<arch>.dmg`, with the `.app` under
`dist/mac-<arch>/`. The host architecture is built by default; choose one explicitly with:

```bash
HX_UNBOUND_ARCH=x64 npm run dist:mac
```

Without a Developer ID, the Mac app is ad-hoc signed. The first launch may require **Right-click → Open**.

### Windows

Requires Windows x64, Node.js 22+, npm, `uv`, and Python 3.10+ (which runs the bundler).

```powershell
npm install
npm run dist:win
```

This produces `dist\HX-Edit-Unbound-<version>-win-x64.exe` (an NSIS installer). The Windows build is x64
only.

### Linux

Requires Linux x86_64 (glibc), Node.js 22+, npm, `uv`, Python 3.10+ (which runs the bundler), and network access on
the first build. The CI release job builds x64 packages; `HX_UNBOUND_ARCH=arm64 npm run dist:linux` builds the same
packages on an arm64 Linux host.

```bash
npm install
npm run dist:linux
```

This produces `dist/HX-Edit-Unbound-<version>-linux-x64.AppImage` and the matching `.deb`. The script bundles the NAM
sidecar, the Floor tools and the app's own Python runtime first, just like the macOS and Windows builds, so the
packaged app does not require Python or Node.js. `HX_UNBOUND_SKIP_BACKEND=1` reuses an existing `build/backend`.

### Bundling options

The build scripts pass extra arguments through to `scripts/bundle-backend.py`. For example, to bundle the app files
without downloading a Python runtime:

```bash
npm run dist:mac -- --skip-runtime
npm run dist:win -- --skip-runtime
npm run dist:linux -- --skip-runtime
```

Rebuilding starts by deleting managed files under `build/backend`, so `--skip-runtime` also removes a runtime
left by an earlier build. `npm run bundle:backend` bundles without running electron-builder.

See [docs/FRONTEND.md](docs/FRONTEND.md) for checkout layout, build details and environment variables.

## Project layout

| Path                                                                     | What it contains                                                                                                                                                                                                                |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`src/`](src/), [`resources/`](resources/), [`test/`](test/)             | The Electron app: main process, preload/IPC bridge, menus, the TypeScript demo/live hosts and USB worker, the React 19 renderer sources, app icons and Node/Vitest tests. The Vite config is [`vite.config.ts`](vite.config.ts) |
| [`sidecar/nam/`](sidecar/nam/)                                           | The JSON-RPC sidecar for PyTorch/NumPy/SciPy NAM conversion, optimization, rendering and loudness measurement, its vendored converter and pytest suite                                                                          |
| [`scripts/`](scripts/)                                                   | Root setup and build tooling: `setup-dependencies.mjs`, `bundle-backend.py`, macOS/Windows/Linux packagers, `after-pack.js`                                                                                                     |
| [`package.json`](package.json), [`package-lock.json`](package-lock.json) | Root npm commands, dependencies and electron-builder build settings                                                                                                                                                             |
| [`config/`](config/), [`tsconfig.base.json`](tsconfig.base.json)         | Per-process TypeScript configs, the Vitest config and the electron-builder wrapper; shared TypeScript compiler options stay at the root                                                                                         |
| [`docs/`](docs/)                                                         | Player guides (macOS, Windows, Linux), manuals (HTML/PDF), live-Floor docs, change history, product notes and screenshots                                                                                                       |
| [`.github/workflows/`](.github/workflows/)                               | Reusable macOS, Windows and Linux build workflows, tests and tagged release publishing                                                                                                                                          |

`build/backend/` and `build/renderer/` are generated and gitignored. The NAM converter is vendored in
`sidecar/nam/vendor/helix-lt-nam/`; the HX Unbound Floor tool is the `lib/hx-unbound-floor/` git submodule (fetch it with
`git submodule update --init --recursive` or `npm run setup`).

## Documentation

- [Documentation index](docs/README.md) — every guide in one place.
- [Manual](docs/guide/manual-en.html) · [PDF](docs/guide/HX-Edit-Unbound-Manual-EN.pdf)
- [macOS guide](docs/README-MACOS.md), [Windows guide](docs/README-WINDOWS.md) and [Linux guide](docs/README-LINUX.md).
- [Floor setup](docs/FLOOR-SETUP.md), [live Workbench workflow](docs/FLOOR-WORKFLOW.md) and
  [firmware/editor compatibility](https://github.com/Suddl3/hx-unbound-floor/blob/main/EDITOR.md).
- [Changes](docs/CHANGES.md), [product vision](docs/PRODUCT-VISION.md) and
  [optimization and A/B](docs/OPTIMIZE-AB.md).
- [Electron app guide](docs/FRONTEND.md) and [upstream lineage](docs/README_UPSTREAM.md).
- [Architecture](docs/ARCHITECTURE.md) — system topology, layer boundaries, and key architectural decisions.
- [AGENTS.md](AGENTS.md) — repository conventions for contributors and coding agents.

## Credits and legal notices

HX Edit Unbound builds on the work of:

- [HX Edit Unbound](https://github.com/Suddl3/hx-edit-unbound) and
  [HX Unbound Floor](https://github.com/Suddl3/hx-unbound-floor) by Suddl3 and the HX Unbound community, including
  savedadodo's firmware work and the Floor's Focus View;
- [hx-stomp-nam-lite](https://github.com/nocaseguy/hx-stomp-nam-lite) by nocaseguy;
- [Andrei Eronin](https://github.com/andreidevs) for the original
  [hx-edit-nam](https://github.com/andreidevs/hx-edit-nam) project and the
  [helix-lt-nam](https://github.com/andreidevs/helix-lt-nam) converter;
- [Neural Amp Modeler](https://github.com/sdatkinson/neural-amp-modeler) by Steven Atkinson.
- [TonePush](https://github.com/crmne/tonepush) — community notes on the Helix USB User IR and assignment opcodes.
- the HX Unbound community testers and reviewers, including Pesketron.

The gear pictures and scenes used by the app and the screenshots above are AI-generated for the HX Unbound project.
You can use the gear pictures in your own project under the [gear-picture terms](docs/GEAR-PICTURES.md). **TONE3000**
and its wordmark belong to TONE3000 and are used only to identify and open their service. **Line 6**, **Helix**, and
**HX Edit** are trademarks of Yamaha Guitar Group. No proprietary Line 6 installers, firmware files, personal captures
or personal API keys are distributed in this repository.
