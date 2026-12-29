# Data Model: Phase 6 Completion and Runtime Retirement

This model describes the persistent records and in-memory contracts introduced or made authoritative by this feature.
Wire details are in `contracts/`; renderer view models continue to be derived from these records.

## 1. Level Source and Guitar Recording

### `LevelSource`

| Field     | Type                | Rules                                                                   |
| --------- | ------------------- | ----------------------------------------------------------------------- |
| `kind`    | `"guitar" \| "nam"` | Required.                                                               |
| `path`    | absolute path       | Must exist and be a readable WAV file.                                  |
| `name`    | string              | Shown in the page; defaults to the guitar name or "NAM test guitar".    |
| `start`   | seconds             | Non-negative. `0` for a recorded take.                                  |
| `seconds` | seconds or `null`   | `null` means use the whole recording; NAM input uses its fixed excerpt. |
| `peak`    | dBFS or `null`      | Recorded guitar uses its measured peak; NAM input uses its known level. |

The active source is selected by preference ID when it still exists, otherwise the last selected recording, otherwise
the NAM input when present. A missing source is a validation error, not a reason to select the Floor output.

### `LevelGuitar`

| Field  | Type          | Rules                                                                     |
| ------ | ------------- | ------------------------------------------------------------------------- |
| `id`   | string        | Stable local identity; never a path.                                      |
| `name` | string        | 1–40 characters; duplicate names replace the previous take for that name. |
| `peak` | number        | Highest measured peak of the retained take, in dBFS.                      |
| `when` | ISO timestamp | Local recording time.                                                     |
| `file` | absolute path | A WAV under the application-managed Level takes folder.                   |

**Store**: `level-guitars.json` contains `{ guitars: LevelGuitar[], last: string | null }`. The store and takes live in
the application data directory, outside the repository. Older single-take data may be migrated by creating one
`g1` entry when the old take exists.

### `LevelScanRequest`

- `presets`: zero or more preset numbers in `0..127`. Empty means the currently loaded preset. The current preset is
  processed last.
- `snapshots`: `"all"` or a positive integer up to the unit's snapshot count. The UI's `1 to 4` style value is a
  bounded upper snapshot number.
- `signal`: selected guitar ID, `"nam"`, or absent to use the normal active-source rule.

### `LevelRow`

One measured or skipped snapshot.

| Field      | Type              | Notes                                               |
| ---------- | ----------------- | --------------------------------------------------- |
| `preset`   | number            | 0–127.                                              |
| `setlist`  | number            | Setlist current at scan time.                       |
| `name`     | string            | Preset name at scan time.                           |
| `snapshot` | integer           | 1-based snapshot number.                            |
| `snapName` | string            | Snapshot name at scan time.                         |
| `lufs`     | number or omitted | Measured loudness.                                  |
| `peak`     | number or omitted | Measured peak.                                      |
| `level`    | number or omitted | Output A Level found before Apply.                  |
| `note`     | string            | Why the measurement was skipped or failed.          |
| `applied`  | number or omitted | Cumulative trim applied by the current Undo record. |

A row has a stable logical key formed from setlist, preset, preset name and snapshot for trim/offset preferences. The
row must never be treated as a value from a different preset after a unit-side switch.

### `LevelUndoRecord`

One-level undo snapshot, persisted outside the repository.

| Field     | Type                | Notes                                         |
| --------- | ------------------- | --------------------------------------------- |
| `saved`   | boolean             | Whether Apply also saved the changed presets. |
| `when`    | ISO timestamp       | Last Apply time.                              |
| `presets` | `LevelUndoPreset[]` | Presets changed by that Apply.                |

Each `LevelUndoPreset` holds the preset/setlist/name and one output entry per final output path:

- `dsp`: 0 or 1.
- `place`: snapshot-value row used for output Level.
- `added`: true when this Apply created the snapshot-controlled assignment.
- `old`: prior per-snapshot Level values, in snapshot order.
- `current`: current Level before Apply.

Apply replaces the single undo record. Successful Undo clears it. A restart may read it and offer Undo until a newer
Apply or successful Undo replaces/clears it.

### Level state machine

| State       | Entry condition                       | Valid exits                                                 |
| ----------- | ------------------------------------- | ----------------------------------------------------------- |
| `idle`      | No Level job.                         | `scanning`, `applying`, `undoing`, `recording`.             |
| `scanning`  | Valid request, source and unit state. | `idle` after complete/cancel/error, with rows and message.  |
| `applying`  | Scan rows and a change plan.          | `idle` after complete/cancel/error; create or replace Undo. |
| `undoing`   | A stored Undo record.                 | `idle`; clear Undo only after full restoration.             |
| `recording` | Audio ready before the countdown.     | `idle`; write take/store only on success.                   |

Only one row can be active. `cancel` requests the active job; busy errors prevent a second job. The scan route,
original preset, snapshot, edit buffer and undo/redo history are restored in every exit path. Apply intentionally
changes the selected snapshot Level values and only saves when its scope requires it.

## 2. A/B Hearing Record

| Entity         | Fields                                                                      | Rules                                                                 |
| -------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `ListenSource` | kind, path, name, start, seconds, peak                                      | Same source rules as Levels.                                          |
| `ListenPair`   | identity, capture, version, cache key, original/pedal paths, match metadata | Only usable when both WAV files and a parseable match record exist.   |
| `ListenState`  | id, key, running, source, which, playing, error, progress fields            | Exposed as `listen`/`listen_source`; `null` after completion or stop. |

The pair key covers source path fingerprint, source offsets/level, capture fingerprint and version fingerprint. Recent
pairs are retained in a bounded cache; incomplete or unreadable directories are not treated as usable. Playback order
is always original, then optimized; the state records which side is playing. Failure to identify the system output as
the Floor means the player may still play on the selected PC output, but the app must never select a known Floor output.

## 3. Floor Look, Art Packs and Transfer

### Persistent records

All Floor files live beside the NAM library, outside the repository:

| File                      | Meaning                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `floor-send.json`         | Store handed to the pinned tool: capture slots, look, backgrounds, pack metadata and optional model pictures. |
| `floor-sent.json`         | Last completed send record, including pictures/backgrounds and what the tool wrote.                           |
| `floor-look.json`         | Look last applied to the Floor and any missing-capture marker.                                                |
| `floor-seen.json`         | Last status read from the Floor, with its source/via/age metadata.                                            |
| `floor-sent.json.partial` | Present while a send can be resumed.                                                                          |
| `<record>.cancel`         | Cooperative cancellation marker read by the pinned tool between pieces.                                       |

Records are read defensively. A malformed file is reported as absent/unreadable and never causes a layout crash or a
false "sent" claim. Writes use a temporary sibling and rename where the format does not require a different protocol.

### `FloorLookSettings`

Tracked settings include `showGearAs`/`realNames`, real-gear picture folder/variant, `floorLook` scene and theme
choices, developer-file path, tool path and full-size capture-art source. The existing settings file remains the
source of truth; the Floor service validates and persists only its own keys.

### `FloorReadiness`

- `ready`: true only when the pinned tool contract is new enough, the developer `.live.json` is usable, HX Edit's
  catalog resources are found and the required USB packages are present.
- `missing`: an ordered, player-readable list of every unmet prerequisite. A partial readiness result must name the
  missing tool, version, developer file, resources or USB package.
- A status read has the narrower requirement of a working tool/status path and does not require the developer file
  unless the tool needs it for that read.

### `FloorPack`

- Identity: `real-named`, `real-plain`, `real-captures` or built-in/scene packs.
- `in_use`: selected look/gear choice.
- `pc`: installed/absent/downloading/unzipping/error state and picture count.
- `floor`: on/not-on/partial/unknown/stale, with reason and optional count.
- Source/destination is application-managed; installs verify expected digest and size before atomic replacement.

### `FloorPackDownload`

- `variant`: named, plain or captures.
- `done`/`total`: bytes, with phase `download` or `unzipping`.
- `running`, `stop`/cancellation state, `error`, `count`, `folder` on success.
- Only one pack download at a time. Cancel removes the partial download and staging folder; a failed checksum leaves
  the previous installed pack in place.

### `FloorTransfer`

| Field        | Type                                                                                          | Rules                                           |
| ------------ | --------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `action`     | `"send" \| "look" \| "status" \| "plan"`                                                      | The pinned tool command.                        |
| `state`      | `idle \| preparing \| waiting-for-link \| running \| cancelling \| resuming \| done \| error` | Visible or queued state.                        |
| `progress`   | phase, done, total, ETA/message                                                               | Mirrors tool JSON events as received.           |
| `recordPath` | absolute path                                                                                 | Record/cancel/partial path owned by the app.    |
| `error`      | player-readable message                                                                       | Required for failed/refused/cancelled outcomes. |

The live worker owns a **hardware lease** with states `held`, `releasing`, `released`, `tool-running`, `resuming` and
`failed`. The lease is acquired before a tool that needs the USB link; the session is paused and its link closed while
the tool runs. Other Level, optimizer, tool or session operations cannot start during this state. Before releasing,
unsaved preset changes require an explicit save/discard/cancel decision. After success, cancellation or failure, the
session is recreated and emits fresh state; a failed recreation is a visible error and must not present an old session
as live.

## 4. Runtime and Worker Records

### `PythonRuntime`

- `command`: absolute executable path.
- `script`: absolute sidecar entry point.
- `cwd`: checkout root or packaged backend root.
- `converter`: absolute `nam2ir.py` path.
- `requirements`: absolute training requirement file.
- `source`: explicit override, bundled runtime or checkout virtual environment.

No item may be derived from a bare `python`/`python3` PATH lookup. A missing runtime is represented as an explicit
resolution failure. The same object supplies the NAM worker and the Floor tool's executable.

### `LiveWorkerRuntime`

The worker keeps two lifetimes distinct:

1. **Persistent runtime**: library repository, NAM converter, Floor service, settings and sidecar handles. It survives
   a hardware lease.
2. **Hardware session**: USB transfer bridge, editor channels, live session state, slot sync and session messages. It
   can be closed and recreated while the persistent runtime remains.

The worker's page protocol gains a hardware/session readiness state so a poll can deliver Floor progress and notices
while the hardware session is temporarily absent. A suspended session must reject edits with a clear notice rather
than touching a stale editor.

### Packaged backend layout

- `runtime/`: bundled Python.
- `sidecar/nam/`: NAM worker, its seven modules and tests excluded.
- `lib/nam/`: converter.
- `lib/hx-unbound-floor/`: pinned tool checkout and license data.
- `requirements-train.txt` (or its explicitly resolved equivalent): training tool pins.
- No `src/` legacy application tree, no HTTP server modules, no session/demo/live modules.

The manifest that describes the bundle must name these sections and their source revision. Packaging tests assert the
absence of the legacy tree and the presence of every required worker/tool file.

## 5. Relationships

- A `LevelGuitar` produces a `LevelSource`; A/B Hear uses the same source selection and shared store.
- A Level scan produces `LevelRow`s; Apply consumes those rows and produces one `LevelUndoRecord`.
- A Floor store is built from the NAM library, the synced slot inventory, look settings and the selected gear choice.
- A Floor send produces a new `floor-sent.json`; a look apply updates `floor-look.json`; both feed `FloorTransfer` and
  Floor page state. A Floor read updates `floor-seen.json`.
- The `PythonRuntime` is shared by the NAM worker and Floor tool. The worker's persistent runtime outlives the
  hardware session during a Floor transfer.
- Oracle-only Python is outside these relationships in the supported application. It may be read by a developer for
  parity, but no runtime record, widget, test or package points to it.
