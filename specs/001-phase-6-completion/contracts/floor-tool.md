# Contract: Bundled Floor Tool

The application owns Floor state, persistence, readiness, Art packs and page messaging. The pinned
`lib/hx-unbound-floor` checkout owns the actual picture/look transfer through its
`helix-floor/floor/auto/floor_look.py` entry point. The application never reimplements that hardware protocol.

## Invocation

- Executable: the Python selected by `PythonRuntimeLocator`; no PATH-only interpreter.
- Arguments: `floor_look.py <action> ... --json` as an argv array, never a shell string.
- Actions used by the application: `send`, `look`, `status` and `plan`.
- `send` and `look` receive `--input <store>` and `--record <record>`.
- `status` receives `--record <record>`; it adds `--full` when no record file exists.
- `plan` receives the store and is read-only; it must not write the Floor.
- The process gets `HX_LIVE_JSON` and `HX_EDIT_RES` from validated app settings/resources when present and
  `PYTHONIOENCODING=utf-8`. Other tool environment variables pass through only as the existing tool contract allows.
- No `shell: true`. No unvalidated path from the renderer is passed as argv.

Environment-independent launch:

```text
python floor_look.py look --input <floor-send.json> --record <floor-sent.json> --json
python floor_look.py send --input <floor-send.json> --record <floor-sent.json> --json
python floor_look.py status --record <floor-sent.json> --json
python floor_look.py plan --input <floor-send.json> --json
```

The actual command may also pass tool-supported options validated by the service. The service must resolve the script
to the pinned checkout/bundle and reject a missing tool or unsupported contract version before spawning.

## Event stream

The tool writes one JSON object per stdout line. Non-JSON process output is diagnostic and must not be treated as an
event. The service forwards `progress` events to the page and retains the last event:

- `progress`: phases such as `prepare`, `start`, `check`; optional `done`, `total`, `eta`, `percent`,
  `pictures`, `backgrounds`, `resumed`.
- `done`: a completed send.
- `look`: a completed look apply/read, with restart/status fields where supplied.
- `status`: a Floor read.
- `error`: a failure; may include `busy`, `timeout`, `why`, `code` and a message.
- `cancelled`: the tool stopped cooperatively.

The process exit code must be interpreted with the final event. A non-zero exit without a terminal event is an error;
a completed final event wins over a later process-code report only where the tool contract says the event is
authoritative.

## Cancellation and deadlines

- Cancellation first writes `<record>.cancel`, which the tool reads between pieces, then waits for the terminal event.
- If the tool does not stop within a bounded grace period, the service kills only its child process and treats the
  transfer as cancelled. Partial records are retained for a later resume only when the tool contract says they are
  resumable.
- App close/worker shutdown follows the same sequence. A crash leaves the tool's partial/record files for the next
  start, but the app must not claim a completed send from a missing terminal event.
- The service applies timeouts suitable for the action: short for status/look/plan and the tool's own long-running send
  budget for send. A timed-out transfer is an error, not success.

## File handoff

Paths are resolved by the service from the library folder:

| File                      | Writer                  | Purpose                                          |
| ------------------------- | ----------------------- | ------------------------------------------------ |
| `floor-send.json`         | App                     | Store consumed by the tool.                      |
| `floor-sent.json`         | Tool, read by app       | Last completed send record.                      |
| `floor-sent.json.partial` | Tool                    | Resumable send progress.                         |
| `floor-look.json`         | App                     | Last applied look/hash and missing-capture note. |
| `floor-seen.json`         | App from a status event | Last reading of the Floor.                       |
| `<record>.cancel`         | App                     | Cooperative stop request.                        |

The app may update its own files atomically. It must not overwrite the tool's record while the tool is running. The
tool's `floor-sent.json` is authoritative for what was actually sent.

## Readiness and page state

- Before each action, readiness checks the pinned tool contract, developer file, HX Edit resources and USB package
  availability according to the action. A missing prerequisite is returned as a player-readable list.
- The page receives a `floor` message with `state`, `rows`, `headline`, `chip`, `pending`, `partial`, `ready`,
  `missing`, `connection`, `art` and related fields already consumed by the Art-pack components.
- `notice` messages carry short progress or failure text. The Floor state remains authoritative for the controls.
- Starting a send/apply/read pauses the live hardware session and displays a busy/leased state. During that interval
  normal live editing is rejected with an actionable notice until the session resumes.

## Compatibility and tests

The service may not invoke the Python send window, the old backend handover line or a browser. It must run with the
application open. Tests use a fake tool process that emits the event stream above and covers readiness, pack state,
send/plan success and failure, cancellation, settings persistence and close cleanup. Real-tool contract tests remain
within the pinned checkout where they can run without a physical Floor.
