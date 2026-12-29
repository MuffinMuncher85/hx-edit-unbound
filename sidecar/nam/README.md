# NAM sidecar

A minimal newline-delimited JSON-RPC worker over stdio for the NAM operations that still need
Python. Its dependency closure lives beside `server.py`: conversion, loudness measurement, audio
recording, optimization, A/B rendering, training-tools management and inventory. The converter is
vendored under `vendor/helix-lt-nam/`. The worker does not serve HTTP, edit USB presets, hold session state, parse the
catalog or manage the library.

## Launching

```bash
.venv/bin/python sidecar/nam/server.py
```

The server speaks only on stdin/stdout. Imported modules' output goes to stderr so stdout always
contains JSON lines. Send one request per line; read zero or more progress notifications and exactly
one response per request id. A closed stdin lets accepted jobs finish before the process exits.
`dispose` cancels jobs and stops the process.

`src/main/services/NamSidecarClient.ts` launches the worker through Node's `spawn`. Main selects
the interpreter and paths with `src/main/services/PythonRuntimeLocator.ts`: an explicit
`HX_EDIT_NAM_PYTHON`/`HX_EDIT_UNBOUND_PYTHON`, the bundled runtime or the checkout `.venv`. It never
falls back to `python`/`python3` on `PATH`. The client has no Electron imports.

## Worker and bundle layout

In a checkout the modules, vendored converter and requirements are all under `sidecar/nam/`:

```text
sidecar/nam/
  server.py, nam_convert.py, nam_level_measure.py, nam_light.py,
  nam_optimize.py, nam_ab_render.py, nam_tools.py, nam_inventory.py
  vendor/helix-lt-nam/   the nine converter files and their LICENSE
  requirements-dev.txt, requirements-train.txt
```

`scripts/bundle-backend.py` copies the worker and vendored converter (without tests or the dev requirements),
`requirements-train.txt` and the pinned Floor tools into `build/backend/`, which Electron
packages as `Resources/backend/` (macOS: `Contents/Resources/backend/`). In both layouts the server
computes its root from its own file, finds its modules beside itself and uses
`vendor/helix-lt-nam/nam2ir.py` as the default converter.

`convert` needs only the standard library and the vendored converter. `measure` additionally needs `numpy`,
`sounddevice` and `soundfile`, and a connected Floor for the reamp path. `optimize` and `render` find
the training interpreter through `nam_light.training_python`, so they need a Python with torch and
neural-amp-modeler (or the pinned helix-lt-nam tools) somewhere that search knows about.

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
`waiting`, `done`, `error`, ...) are copied from the job events; `percent` is added when a step count
is known.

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

`convert` delegates only the conversion; slot validation stays with the session. `cancel` is
cooperative: optimization and rendering interrupt their child tool, while a conversion or
measurement already running is allowed to finish and is then reported as cancelled (the converter's
own 30-second timeout still applies).

## Tests

```bash
npx vitest run test/unit/nam-sidecar-client.test.ts        # Node stub: framing, correlation, progress, cancel, dispose
.venv/bin/python -m pytest sidecar/nam/tests -q             # worker closure, payloads and job orchestration
```

The Node test uses a standalone stub (`test/unit/fixtures/nam-sidecar-stub.mjs`) and needs no Python.
The Python tests start the real server as a subprocess and convert a tiny A2 Lite `.nam` fixture with
`vendor/helix-lt-nam/nam2ir.py`. They also copy the worker and converter to an isolated folder with no legacy tree and
prove startup/import behavior there.

`requirements-dev.txt` installs the worker's test and audio packages into the checkout `.venv`.
`requirements-train.txt` pins the optional training tools; the worker does not require torch for
conversion, measurement, readiness or cancellation.
