# HX Edit Unbound on Linux

HX Edit Unbound is a standalone Electron desktop application with TypeScript session hosts. Its AppImage and `.deb`
packages carry their own Python runtime for the slim NAM/audio sidecar and the pinned HX Unbound Floor tools, so a
player needs no Python, Node.js or terminal; the optional TONE3000 selection uses the system browser. There is no
Python session/HTTP backend. Line 6 HX Edit 3.82 is a one-time **data source**: its local catalog files tell HX Edit
Unbound what models exist, and the app copies the allowlisted metadata into its own per-user store so the source
folder can then be removed. HX Edit itself is never started, copied or patched.

## Requirements

| Component | Requirement                                                                                                             |
| --------- | ----------------------------------------------------------------------------------------------------------------------- |
| Linux     | x86_64 with glibc (such as Ubuntu 22.04 or newer); an arm64 build can be made on an arm64 Linux host                    |
| HX Edit   | A `res` folder copied from an official Line 6 **HX Edit 3.82** installation you are entitled to use                     |
| Helix     | A Helix Floor with [HX Unbound Floor](https://github.com/Suddl3/hx-unbound-floor) firmware for NAM editing and live USB |
| Optional  | A TONE3000 account and its **Publishable Key** (`t3k_pub_…`)                                                            |

The app recognises both Helix Floor and Helix LT USB product IDs. No hardware is required to open the offline demo.
The Linux CI build and the packages it publishes are x64.

## Install

1. Copy the `res` folder from an HX Edit 3.82 installation you are entitled to use.
2. Download either installer from the project's **Releases** page:
   - `HX-Edit-Unbound-<version>-linux-x64.AppImage`: make it executable and run it;
   - `HX-Edit-Unbound-<version>-linux-x64.deb`: install it with your package manager, for example
     `sudo apt install ./HX-Edit-Unbound-<version>-linux-x64.deb`.
3. Start **HX Edit Unbound**.

If the AppImage will not start, install your distribution's FUSE 2 package or use the `.deb`. On first launch the app
asks for the `res` folder. The answer is remembered in `desktop.json`; no HX Edit installation or running HX Edit is
needed afterwards.

## Use

- With **no Helix connected**, the Workbench opens an in-memory demo preset. Its banner says that it is the offline
  demo.
- With a **Helix Floor connected on USB**, close HX Edit first and start HX Edit Unbound. The banner should say
  `LIVE` and name the unit and loaded preset. Edits then go to the Floor's edit buffer; the **Presets view's Save**
  is the separately confirmed flash write. The top-bar **Save** button and Ctrl+S export preset JSON in this build.
- With HX Edit running, the app cannot open the same USB interface. It falls back to the demo and the banner
  explains why. Quit HX Edit and restart HX Edit Unbound to try again.
- **Editor | Focus** switches to the Focus view, a larger view of the selected block. The Focus view shares the
  preset, selection and undo state with the Workbench; its **Editor** button returns.
- The **Tuner** button (Workbench → Tuner, or Ctrl+T) listens to an audio input. Choose the Helix USB audio input in
  the tuner when it is offered.
- With a live Floor, **Library** reads and writes its 128 User IR slots, installs or previews NAM captures, and keeps
  the NAM library on this PC. **Bypass and controllers** edits a block's assignments, and **Levels** scans and trims
  output levels through the recorded guitar or NAM input. The first optimizer/version job offers the training-tools
  download; **Hear** then plays a loudness-matched original/version pair on this PC.
- **TONE3000** (the rail button) opens TONE3000's choose-tone page in your browser. After you select a tone, its
  first compatible A2 model is added to the NAM library. This build does not embed a TONE3000 catalogue or preview.
- After a confirmed live **Save**, the preset name in the top bar can be changed; the stored name is written back
  and read again. The top-bar Save shortcut exports the live preset as preset JSON, and a JSON exported live can be
  imported back. Demo-format preset JSON also imports live for the model kinds the session can place. **File → Export
  Helix File…** writes an HX Edit `.hlx` preset and **Open Helix File (.hlx)…** applies its chain as edits with the built-in
  TypeScript converter; `.hls`/`.hlb` containers remain a demo command. The Presets view can look at another setlist's
  names and load a preset there.
- **Floor look → Save for the Floor** keeps your look choices in local settings. **Art packs** downloads/cancel/dismiss
  and Check/Save/Send/Apply use the pinned HX Unbound Floor tools (the `lib/hx-unbound-floor` submodule; set
  `HX_UNBOUND_FLOOR` to use another checkout) under a hardware lease while the app stays open. The firmware builder's
  `.live.json` developer file is still required for a transfer; the page says what is missing. No separate send window
  or app relaunch is involved.

The full controls, current limitations and data locations are in the [manual](guide/manual-en.html). The live-session
boundary is in [FLOOR-WORKFLOW.md](FLOOR-WORKFLOW.md).

The live USB link uses the bundled `pyusb` and `libusb-package` libraries. If the banner says the USB library is
missing, reinstall the app. If the Floor is connected but no live session starts, check that your user can open the
Floor's USB device (a udev rule for the device is the usual fix) and that HX Edit is closed.

## Build from a checkout

Requirements: Linux x86_64 (glibc), Node.js 22 or newer, npm, `uv`, Python 3.10 or newer to run the bundler, and
network access on the first build. Packaging runs on the Linux architecture the app is for.

```bash
npm install                   # npm packages + sidecar dev requirements into .venv
npm start                     # run the Electron app
npm test                      # Node test suite (use xvfb-run on a headless host)
.venv/bin/python -m pytest -q
npm run dist:linux            # bundle the runtime and build the AppImage and .deb
```

This produces `dist/HX-Edit-Unbound-<version>-linux-x64.AppImage` and the matching `.deb`, with the app under
`dist/linux-unpacked/`. `HX_UNBOUND_ARCH=arm64 npm run dist:linux` names the host architecture explicitly (build on
an arm64 Linux host). `--skip-runtime` is passed through to the bundler; without a bundled runtime the app uses the
project `.venv` or an explicit `HX_EDIT_NAM_PYTHON`/`HX_EDIT_UNBOUND_PYTHON` and never searches `PATH`.
`HX_UNBOUND_SKIP_BACKEND=1` reuses an existing `build/backend`.

Developer-only environment variables:

| Variable                     | Effect                                                                                 |
| ---------------------------- | -------------------------------------------------------------------------------------- |
| `HX_EDIT_UNBOUND_RESOURCES`  | Legacy migration source override; ignored once a managed catalog is active             |
| `HX_EDIT_UNBOUND_PYTHON`     | Explicit Python interpreter for the NAM sidecar and Floor tools, tried first           |
| `HX_EDIT_UNBOUND_BACKEND`    | Backend bundle root (`sidecar/nam`, `lib/hx-unbound-floor`, `runtime`)                 |
| `HX_EDIT_UNBOUND_RENDERER`   | Renderer asset root for pictures/metadata; not a runtime or Python path                |
| `HX_EDIT_UNBOUND_DEVTOOLS=1` | View → Developer Tools and Reload in a packaged build                                  |
| `HX_EDIT_NAM_TRAIN_PYTHON`   | A Python with the training packages (`torch`, Neural Amp Modeler) for optimization/A-B |

## Where things are kept

| Path                                         | Contents                                                                         |
| -------------------------------------------- | -------------------------------------------------------------------------------- |
| `~/.config/HX Edit Unbound/desktop.json`     | The remembered HX Edit `res` folder                                              |
| `~/.config/HX Edit Unbound/logs/desktop.log` | Startup, sidecar/tool and fatal-error output                                     |
| `~/.config/HX Edit Unbound/catalog/`         | The managed HX Edit catalog                                                      |
| `~/HX Edit NAM/tone3000-publishable-key`     | The saved TONE3000 Publishable Key, when you save one                            |
| `~/HX Edit NAM/NAM Library/`                 | The live session's persistent NAM library (`catalog.json` and the capture files) |
| `~/HX Edit NAM/train-venv/`                  | The optional Python environment for optimization and A/B                         |
| `~/HX Edit NAM/workbench/`                   | Converted payloads, A/B renders and work files                                   |
| `~/HX Edit NAM/settings.json`                | Floor look and Show gear as choices                                              |
| `~/HX Edit NAM/workbench-prefs.json`         | Levels preferences                                                               |

The live NAM library is persistent. The demo's seeded capture library, preset and edits live in memory for the run
and are not written to disk. A TONE3000 selection is downloaded into the persistent library and mirrored into the
demo's in-memory copy.

## Troubleshooting

| Symptom                                                          | Check                                                                                                                                              |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| The app asks for HX Edit every launch                            | Confirm the selected folder contains `HelixModelDefs.bin`, `HX_ModelCatalog.bin` and `HelixControls.json`; or set `HX_EDIT_UNBOUND_RESOURCES`      |
| Banner says the demo is active although a Floor is connected     | Quit HX Edit completely; check that your user can access the Floor's USB device                                                                    |
| The app cannot start: no Python runtime                          | Rebuild with the bundled runtime, or point `HX_EDIT_NAM_PYTHON` at a Python with the sidecar/Floor-tool packages                                   |
| Save does not appear to work                                     | The top-bar **Save** and Ctrl+S export preset JSON. Use the **Save** control in the **Presets** view in a live session and confirm the flash write |
| A NAM slot shows the wrong name or "IR"                          | Let Library read the slots again. Matching is by content id; a capture that is not in the library remains a plain IR                               |
| Optimization or Hear reports that the training tools are missing | Accept the one-time download, or set `HX_EDIT_NAM_TRAIN_PYTHON` to a Python that imports `torch` and has `nam` installed                           |
| Need the cause of a startup failure                              | Read the tail of `logs/desktop.log`                                                                                                                |

## Manuals and further reading

- [Manual](guide/manual-en.html) · [PDF](guide/HX-Edit-Unbound-Manual-EN.pdf)
- [Floor setup](FLOOR-SETUP.md) and [live workflow](FLOOR-WORKFLOW.md)
- [What's new](CHANGES.md) and [project README](../README.md)
