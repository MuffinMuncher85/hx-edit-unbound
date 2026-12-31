# Map of the standalone editor

What is where, and where to begin. The rules are in [AGENTS.md](AGENTS.md).

## The parts
| Folder | What it is |
|---|---|
| `app/` | the window (Electron, JavaScript): `main.js`, its helpers in `lib/`, and the pages only this editor has |
| `hxhost/` | the host (Python): the USB link, what is known of the Floor, and all the work. Starts in `main.py` |
| `../src/` | shared with HX Edit Unbound: the Workbench and Focus Mode pages, the NAM and picture code |
| `parts/` | modules that replace those of the same name in `../src/`, for this editor only ([README](parts/README.md)) |
| `fakefloor/` | a made-up Floor, for the tests and for starting without one |
| `tests/`, `app/tests/` | tests of the host and of the window |
| `live/` | checks on a real Floor. **Many write to it** |
| `pack/` | makes the programs for Windows, Linux and Mac ([PACK.md](PACK.md)) |

## The way of a click
```
page (../src/*.html, app/pages)  ->  app/main.js  ->  hxhost/pages.py: is the request right?
   ->  an area_*.py, or session.py itself  ->  client.py  ->  transport.py  ->  floorusb.py  ->  Floor
```
And back: the Floor's notice -> `notices.py` -> `session.py` -> a new `view.py` -> `pagestate.py` makes the state -> the page draws it.

Window and host are two processes. They exchange one JSON object a line; [CONTRACT.md](CONTRACT.md) has every message.
An **area** (`hxhost/area.py`) is one subject the pages can ask about. `make_areas` in `main.py` puts them all together.

## To change ..., begin at ...
All in `hxhost/` unless a folder is named. Most areas have their test in `tests/test_<file>.py`.

| Subject | Files |
|---|---|
| Blocks: add, move, another model | `area_edit.py`, `area_drag.py`, `area_clip.py`; the edits themselves: `edits.py`, `edits_clip.py`, `edits_route.py` |
| Knobs, undo, unsaved changes | `session.py`, `journal.py`, `echoes.py` |
| Assignments, snapshots, Command Center | `area_assign.py`, `edits_assign.py`, `area_command.py`, `commands.py` |
| Save, Save As, copy and move presets | `area_save.py`, `area_places.py`, `presetstore.py`; the window: `app/sheet_page.js` |
| Import, export, backup, restore | `area_files.py`, `hxfiles.py`, `hxbackup.py`, `floorbackup.py`, `restore.py` ([FILES.md](FILES.md)) |
| A preset's bytes | `preset.py`; as HX Edit's files have it: `tone.py`; HX Stomp and others: `otherdevices.py` |
| NAM library, captures on the Floor | `area_library.py`, `capturestore.py`, `captureput.py`, `sendqueue.py`, `parts/nam_library.py` ([STORE.md](STORE.md)) |
| Lighter versions, Levels, preview | `versions.py`, `area_levels.py`, `leveldesk.py`, `previewdesk.py`, `preview.py` |
| TONE3000 | `area_tone.py`, `parts/tonesite.py`, `app/lib/tone.js` |
| IRs, and which presets play one | `irs.py`, `irfile.py`, `irslots.py`, `iruse.py` |
| Pictures and looks | `area_looks.py`, `artpacks.py`, `floorlooks.py`, `livelook.py`, `looksguard.py` |
| Favourites, Global EQ, tempo, settings | `area_favourites.py`, `area_geq.py`, `area_tempo.py`, `area_settings.py`; the page: `app/pages/` |
| The models' names and values | `catalog.py`; where HX Edit's files come from: `firststart.py`, `savedhx.py`, `installer.py` |
| The USB link | `floorusb.py`, `wire.py`, `stream.py`, `transport.py`, `client.py`, `protocol.py` |
| Tools the player downloads | `tooldesk.py`, `toolfetch.py`, `toolpipe.py`, `toollink.py` |
| Menus, keys, preferences | `app/lib/menu.js`, `app/lib/keys.js`, `app/prefs_page.js`, `area_preferences.py` |
| What the pages look like | `../src/workbench.html`, `../src/focus_view.html`: both editors show them |

## Hard places
- `area_library.py` (1,400 lines), `session.py` (1,200) and `parts/nam_library.py` (1,400) each hold one very large class. Read the note at the top, then only the method you need
- Which presets play a capture or an IR is known only after they have all been read. Code that takes something off the Floor has to wait for that
- An area may be asked from the app's thread or from the session's worker: `area.py` says which is which
