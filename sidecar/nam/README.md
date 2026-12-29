# NAM sidecar

A minimal newline-delimited JSON-RPC server over stdio for the NAM operations that still need Python.
It does not reimplement anything: `convert` and `measure` call `lib/legacy/src/nam_convert.py` and
`nam_level_measure.py` in process, and `optimize` and `render` spawn the training Python exactly the
way `nam_optimize.py`, `nam_light.py` and `nam_ab_render.py` already do. The rest of the Python backend
is untouched and is still the runtime path while Phase 6 lands.

## Launching

```bash
.venv/bin/python sidecar/nam/server.py
```

The server speaks only on stdin/stdout. Any output from imported modules is redirected to stderr so
stdout always contains JSON lines. Send one request per line; read zero or more progress notifications
and exactly one response per request id. A closed stdin lets accepted jobs finish before the process
exits. `dispose` cancels jobs and stops the process.

`src/main/services/NamSidecarClient.ts` launches the same script through Node's `spawn` with a
configurable executable, arguments, script path, cwd and environment. Its defaults are
`HX_EDIT_NAM_PYTHON` (or `HX_EDIT_UNBOUND_PYTHON`) or `python3`/`python`, and
`sidecar/nam/server.py` relative to the application root. The client has no Electron imports.

## Packaged layout

`scripts/bundle-backend.py` copies this folder to `build/backend/sidecar/nam/`, which Electron packages
as `Resources/backend/sidecar/nam/` (macOS: `Contents/Resources/backend/`). The server finds its modules
under `lib/legacy/src` in a checkout and under `src` beside the sidecar folder in the bundle; the
converter is `lib/nam/nam2ir.py` in both layouts, and the training pins are
`lib/legacy/requirements-train.txt` in a checkout and `requirements-train.txt` beside `src/` in the bundle.
The main process resolves those paths, launches the
sidecar with `HX_EDIT_NAM_PYTHON` (or `HX_EDIT_UNBOUND_PYTHON`) if set, else the bundled Python
runtime when one is present, else a resolved Python, and passes the converter path explicitly.

`convert` needs only the standard library and `lib/nam/` (the default converter is
`lib/nam/nam2ir.py`). `measure` additionally needs `numpy`, `sounddevice` and `soundfile`, and a
connected Floor for the reamp path. `optimize` and `render` find the training interpreter through
`nam_light.training_python`, so they need a Python with torch and neural-amp-modeler (or the pinned
helix-lt-nam tools) installed somewhere that search knows about.

## Protocol

A request is one JSON object per line:

```json
{ "id": "nam-1", "method": "convert", "params": { "files": ["/x/amp.nam"], "workspace": "/tmp/work" } }
```

A successful response is `{"id": "nam-1", "result": {...}}`; a failure is
`{"id": "nam-1", "error": {"code": "operation_failed", "message": "..."}}`. Error codes are
`parse_error`, `invalid_request`, `invalid_params`, `method_not_found`, `operation_failed` and
`cancelled`. A malformed line gets an error response with `"id": null`, and the server keeps running.

Jobs may emit notifications before their response:

```json
{
  "method": "progress",
  "params": {
    "jobId": "nam-1",
    "stage": "optimize",
    "step": 12,
    "steps": 400,
    "percent": 3,
    "best": 0.0045,
    "message": "Starting"
  }
}
```

`jobId` defaults to the request id; clients normally send `params.jobId` so progress and `cancel` use
the same id. The stage is the method name. Job-specific fields (`step`, `steps`, `best`, `esr`,
`waiting`, `done`, `error`, ...) are copied from the existing job events; `percent` is added when a
step count is known.

### Methods

| Method           | `params`                                                                                                                                               | Result                                                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ping`           | `{}`                                                                                                                                                   | `{"pong": true, "protocol": 1, "name": "hx-edit-unbound-nam-sidecar"}`                                                                                    |
| `convert`        | `files` (paths), `workspace`, optional `converter`                                                                                                     | `{"paths": [...], "entries": [{"path": ...}]}` from `nam_convert.convert_batch`                                                                           |
| `measure`        | `diPath`, optional `start`, `seconds`, `peak`                                                                                                          | The `nam_level_measure.checked(measure(...))` result, including `ok`, `lufs`, `peak`, `setup`/`silent` diagnostics                                        |
| `optimize`       | `capture`, `output`, `version` (`pedal` default, `light16`, `light14`), optional `converter`, `fitter`; `layers` + `steps` for the older light trainer | The final job state plus `path` and `converter` (the fitter/trainer id): `OptimizeJob` (pedal) or `LightJob` (lighter layers)                             |
| `tools_download` | optional `converter`                                                                                                                                   | The `nam_tools.ToolsJob` final state (`done`, `text`, `step`, `steps`), with progress notifications while the helper scripts and training Python download |
| `render`         | `fitter`, `capture`, `version`, `source`, `out`, optional `start`, `seconds`, `peak`                                                                   | The `nam_ab_render.py` match (`originalLufs`, `pedalLufs`, `difference`, ...)                                                                             |
| `cancel`         | `jobId`                                                                                                                                                | `{"jobId": ..., "cancelled": true}` or `false` when the job is not running                                                                                |
| `dispose`        | `{}`                                                                                                                                                   | `{"disposed": true}`, then the server exits                                                                                                               |

`convert` delegates only the conversion; slot validation (`firstSlot`, `namOnly`, occupied slots)
stays with the session for now. `cancel` is cooperative: optimization and rendering interrupt their
child tool, while a conversion or measurement already running is allowed to finish and is then
reported as cancelled (the converter's own 30-second timeout still applies).

## Tests

```bash
npx vitest run test/unit/nam-sidecar-client.test.ts        # Node stub: framing, correlation, progress, cancel, dispose
.venv/bin/python -m pytest -q lib/legacy/tests/test_nam_sidecar.py
```

The Node test uses a standalone stub (`test/unit/fixtures/nam-sidecar-stub.mjs`) and needs no Python.
The Python test starts the real server as a subprocess and converts a tiny A2 Lite `.nam` fixture with
`lib/nam/nam2ir.py`.

## What is still missing

The NAM modules still live in `lib/legacy/src`; only the sidecar itself is copied under `sidecar/nam/`.
The bundled Python runtime carries numpy, sounddevice and soundfile (so conversion and measurement work)
but not torch, scipy or neural-amp-modeler, so optimization and rendering still need a training Python
(`HX_EDIT_NAM_TRAIN_PYTHON`, or one `nam_light.training_python` finds). Moving the NAM modules under
`sidecar/nam/` and adding a protocol version/handshake when the sidecar becomes the runtime path remain
follow-up work.
