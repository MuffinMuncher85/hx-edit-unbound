# HX Edit dependencies

HX Edit Unbound is a standalone Electron app. It does not start, patch or inject into Line 6 HX Edit, and it does not
read HX Edit's executable or application code.

HX Edit **3.82** is a **one-time import source**, not an ongoing requirement. On first run the app asks for a local
HX Edit 3.82 resource folder, validates the allowlisted metadata with the existing readers, copies it into an
application-owned catalog generation below Electron's per-user `userData` folder, and from then on reads only that
managed copy. The original HX Edit installation or copied resource folder can be moved or deleted afterwards.

The normal Workbench and Focus View model pictures are the app's own generated renders (see
[Bundled model art](#bundled-model-art)).

## At a glance

| Area                                  | Imported members                                                   | Capability |
| ------------------------------------- | ------------------------------------------------------------------ | ---------- |
| Core Workbench / offline demo         | `HelixModelDefs.bin`, `HX_ModelCatalog.bin`, `HelixControls.json`  | `core`     |
| Live USB editing                      | Core plus `Helix.sym`                                              | `live`     |
| `.hlx` import/export                  | `Helix.sym`, `HX_ModelCatalog.json`, the 19 named `.models` files  | `hlx`      |
| Floor look / Art packs / Send / Apply | Core + symbol metadata and the generated application-owned art map | `floorArt` |

USB interface ownership and operating-system driver readiness are separate hardware checks: a successful catalog
import never marks those checks successful. On macOS the USB link uses the bundled `libusb-package` DLL/ dylib; on
Windows it uses the system driver. They are not part of catalog readiness.

## What an import accepts

Only regular files with these exact fixed names are accepted from the selected folder (no recursive walk, installers,
executables, or source icon folders):

- Core: `HelixModelDefs.bin`, `HX_ModelCatalog.bin`, `HelixControls.json`
- Symbol table: `Helix.sym`
- `.hlx` metadata: `HX_ModelCatalog.json`, `amp.models`, `cab.models`, `cabmicirs.models`,
  `cabmicirswithpan.models`, `compressor.models`, `delay.models`, `distortion.models`, `eq.models`, `filter.models`,
  `fixed.models`, `gate.models`, `io.models`, `modulation.models`, `pitch-synth.models`, `preamp.models`,
  `reverb.models`, `sendreturn.models`, `volumepan.models`, `wah.models`

A symlink or other non-regular source entry fails validation. Core members must parse under the supported HX Edit 3.82
readers; a missing or invalid Core member rejects the import. Missing optional members still activate a usable Core and
are reported per capability. The accepted version is identified by validated content and recorded in the manifest; it
is not inferred from a folder name and no more precise source version is claimed.

## Managed store

The store lives in `<userData>/catalog`:

```text
catalog/
├── state.json                     # schemaVersion, activeGeneration, optional pendingRestartGeneration
└── generations/<generationId>/
    ├── manifest.json              # profile, members, lengths/digests, Floor map and manifest digest
    ├── files/                     # the allowlisted reference files
    └── derived/floor-art-map.json # generated from managed metadata + the app's own pictures
```

Each import writes a fresh staging folder, verifies the copy, and atomically replaces `state.json`. Failed, cancelled
or interrupted imports leave the previous generation active. A generation already handed to a running session is
never modified; a later import is recorded as pending and used after the next restart. `state.json` contains no source
path, discovery result or player data.

The manifest is integrity-checked and every member's length and SHA-256 digest is rechecked before a generation is
selected. A missing, malformed or corrupt active generation is reported as a catalog failure and offers a managed
repair; it never falls back to a legacy HX Edit location. An old generation may be retained on disk, but it is not
selected as an implicit fallback after activation.

## Capability readiness

Readiness is derived from the valid snapshot, never trusted from an editable field:

| Capability | Available when                                                                                    |
| ---------- | ------------------------------------------------------------------------------------------------- |
| `core`     | All Core members exist and pass integrity                                                         |
| `live`     | Core is available and `Helix.sym` is valid                                                        |
| `hlx`      | `Helix.sym`, `HX_ModelCatalog.json` and all 19 `.models` files exist and pass integrity           |
| `floorArt` | Core and symbol metadata are available, the Floor map is complete, and its bundled pictures exist |

One optional omission never changes another capability's result. `.hlx` metadata is loaded only when the capability is
requested; without it those commands explain what is missing and the editor still starts.

Workbench ▸ **Catalog…** shows the active profile and per-capability readiness, names missing members, offers
**Import or Repair…**, and says when a restart is needed. The startup import, migration offer, result report and retry
flow are native Main-process dialogs; the renderer gets no filesystem access.

## Existing setups and migration

An existing saved (or previously discovered) HX Edit source gets a **one-time** migration offer:

- **Migrate Now** imports that source, clears the remembered source setting, and makes the managed snapshot
  authoritative.
- **Not Now** keeps the direct-source setup working and records that the offer was made, so startup does not keep
  showing the prompt. Workbench ▸ Catalog… can start the migration later.

After a successful migration, normal startup ignores the saved source, environment overrides, default install
locations and the folder used for the import. A new installation does not automatically adopt a discovered HX Edit
folder; it guides a one-time import before starting a session. Player data (presets, libraries, settings, keys) is
independent and is untouched by every import outcome.

The app does not download catalog data, extract installers, or bundle Line 6 reference files in a release. A Linux user
supplies a resource directory copied from an HX Edit 3.82 installation they are entitled to use. Release-artifact
checks keep catalog members out of the packaging configuration.

## Bundled model art

Workbench and Focus View draw stock model pictures from the app's generated render set at
[src/renderer/static/img/helix_model_icons/hxedit](../src/renderer/static/img/helix_model_icons/hxedit).
It contains 433 PNGs with the same filenames as HX Edit's stock pictures, including generated replacements for the six
input/output strip files that previously had no owned picture; the app's mapping is in
[icons.json](../src/renderer/static/img/helix_model_icons/icons.json), and the generated origin is described in
the [image-set README](../src/renderer/static/img/helix_model_icons/README.md). Optional larger renders still come
from the same own art pack, not from HX Edit.

During import the app derives `derived/floor-art-map.json` from the managed `HX_ModelCatalog.json` and `Helix.sym`
plus its own picture set. Floor readiness consumes that generated map and the application's assets; it no longer
needs an HX Edit resource marker, and the Floor tool is started without `HX_EDIT_RES` being set by the app.

## Pinned HX Unbound Floor tools

`lib/hx-unbound-floor/` is a git submodule pinned to a reference-compatible revision of the HX Unbound Floor tools.
It supplies the Floor look/Art-pack transfer program and the synthetic protocol fixtures that support the firmware
feature-parity tests. It is not bundled into the JavaScript build and does not replace the Floor's firmware; a
physical-device transfer still requires the matching firmware and the prerequisite checks reported by the page.

## Not runtime dependencies

- The HX Edit executable/application code, its installer/uninstaller, and the rest of its resource tree.
- Old prepared-copy helpers (`prepare_copy`, `patch_catalog`, `patch_model_art`, …) and developer scripts. They are
  not called by the Electron app.
- The app's own `HX Edit NAM` data folder, the managed `catalog` folder, and optional art packs are app data.

[FLOOR-SETUP.md](FLOOR-SETUP.md) describes the install requirement from a player's point of view.
