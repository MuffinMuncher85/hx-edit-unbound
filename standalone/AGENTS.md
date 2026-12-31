# For whoever changes this code, person or AI

The standalone editor for the Helix Floor. Start with [MAP.md](MAP.md): what is where, and where to begin for a given change.
These rules are for `standalone/`.

## Run and test
Python 3.12 and Node 24 are what GitHub's check uses. From this folder:

| | |
|---|---|
| Set up | `python -m pip install -r pack/requirements.txt pytest pytest-xdist`, then `npm ci` in `app` |
| Host tests | `python -m pytest -n 4 tests` (one file: `python -m pytest tests/test_area_edit.py`) |
| Window tests | `npm test` in `app`: its windows open beside the screen, where nobody sees them |
| Start without a Floor | `.\start.ps1 -Fake FOLDER` or `sh start.sh --fake FOLDER`: a folder of presets named `0_000.bin` ... |
| Never a real Floor | set `HXU_NO_USB=1` |

A skipped test is not a passed one. Some need files that cannot be in this repository (FILES.md, "Real data for the tests"): say which were skipped.

## A real Floor
- `live/` talks to a real Floor, and many of its scripts write to it. Run one only when the Floor's owner has said so, with a backup made first
- `live/compare_floor.py save FILE` before and `compare FILE` after shows what a run left changed. It only reads
- Say what was tried on a real Floor and what only on the made-up one (`fakefloor/`)

## Rules that keep a player's presets safe
- **The Floor is the truth.** Do not keep a second idea of its state: `hxhost/session.py` is the one owner
- **One worker.** What changes the preset goes through `session.ask(...)`. An area's `own` requests, `seen` and `state` must not wait for the Floor
- **Every edit has its inverse** (`hxhost/edits.py`), so that Undo works
- **Writes to stored places are looked at before and after.** Use `presetstore.py`, `irs.py` and the store's own code, never a raw command
- **Nobody loses a sound unasked.** Before a capture or an IR slot is emptied, ask which presets play it (`players.py`, `iruse.py`). Not known yet is not "none"
- Numbers of the Floor's protocol have names in `hxhost/protocol.py`. Do not guess new ones: write down how one was found

## Rules of the code
- **`src/` belongs to HX Edit Unbound too.** A change there changes both editors, so run the tests in `../tests` as well
- `parts/` comes before `src/`: a module there replaces the one of the same name. Get shared modules with `editor.module(name)`
- A new request or message between page and host goes into [CONTRACT.md](CONTRACT.md) in the same change
- A new subject gets its own `hxhost/area_*.py` and its own test file. Do not make `area_library.py`, `session.py` or `parts/nam_library.py` larger: they are too large already
- Each file starts with what it is for. A comment says why, or what the Floor does, not what the next line does
- New code is written to be read: whole words as names, one step on a line, no function inside a function where a method will do. Some of the older code is denser than this. Make it plainer where you change it, not in a rewrite of its own
- What a player reads is in plain words and says what to do next

## What never goes in
Files, pictures or texts of Line 6; anybody's presets, captures, keys or paths. Tests use made-up data (`tests/made_*.py`, `app/stub/made_up.js`).

## Before a pull request
Run both sets of tests, keep it to one subject, and say what was not tested. Check that MAP.md is still right if files came, went or changed their purpose.
