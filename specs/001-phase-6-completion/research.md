# Research: Phase 6 Completion and Runtime Retirement

**Date**: 2026-12-28
**Feature**: [spec.md](./spec.md)

## Inputs Reviewed

- `docs/TODO.md` and `docs/SPEC.md`
- The Phase 6 implementation under `src/main/`, `src/domain/backend/live/`, `src/domain/backend/usb/` and
  `sidecar/nam/`
- The Python implementations being replaced: `live_levels.py`, `nam_level*.py`, `live_floor.py` and `floor_send.py`
- Existing consumers and tests: `test/unit/`, `lib/legacy/tests/`, `test/electron*.test.js`
- Packaging and runtime paths: `scripts/bundle-backend.py`, `scripts/setup-dependencies.mjs`,
  `src/main/services/paths.ts` and the Python-runtime package manifest

## Current Evidence

The remaining work is real, not just stale documentation:

- Levels currently returns one unavailable notice for each of the six Level actions.
- A/B Hear code exists and is constructed by the optimizer hub, but no unit test mentions its service, source or
  player classes.
- Live Floor actions are answered by a generic unavailable notice; the Python `floor_send` implementation has no
  TypeScript counterpart.
- Forced-Python selection and the Python HTTP fallback are still compiled, tested and packaged.
- The NAM sidecar prepends `lib/legacy/src` to `sys.path`; its seven required modules still live in that tree.
- 30 TypeScript/TSX application files exceed 350 physical lines. Another 12 `src/main/services` files, 14
  `src/renderer/workbench/services` files and `src/main/app/Application.ts` exceed the tighter 250-line service target
  while remaining below 350. The complete union is 42 files.
- Vitest has no coverage provider configured, and the Electron smoke still uses `HX_UNBOUND_TS_DEMO=0`, which selects
  the Python oracle.

## Decisions

### R-001: Levels orchestration belongs in the live USB worker

**Decision**: Implement `LiveLevelsService` in the main-process service layer hosted by the live USB worker, beside
`LiveSlotService`. Give it a narrow session adapter for reading and writing the live edit buffer, loading presets and
snapshots, changing routes, saving and restoring history.

**Rationale**: A Level scan must read and mutate the edit-buffer sections, routing values, snapshot rows and undo
history in the same worker that owns the USB editor. Moving the orchestration to the main thread would require
sending those operations and raw blobs across the worker boundary or duplicating the blob logic. The existing long-job
pattern already keeps the worker responsive: the action starts background work, returns page messages, and publishes
state through polling.

**Alternatives considered**:

- Run the orchestrator in Main and add detailed USB/blob RPCs. This adds a second implementation of routing and
  snapshot rules and makes the apply/undo transaction span two processes.
- Move the live session into Main. This would block the Electron main loop during synchronous USB operations.
- Keep the Python `live_levels.py` orchestration. This contradicts the retirement requirement.

**Consequences**: The service owns busy state, job generation, cancellation, undo records and cleanup. Page-visible
progress is delivered over the existing session status channel. The pure Level calculations and validation belong in
`src/domain/backend/live/levels/`, not in the service class.

### R-002: Reuse `measure` and add only the missing audio RPCs

**Decision**: Use the existing NAM sidecar `measure` RPC for each scan snapshot. Add `level_ready` to validate audio
libraries and the Floor audio device before starting a countdown, and `level_record` to capture a named guitar take
and optionally write a short test signal. Keep the converter and A/B render RPCs unchanged.

**Rationale**: The current `measure` method already calls the Python `nam_level_measure.measure` function with a DI
path, start offset, duration and playback level. The only missing behaviours are audio readiness and recording a
player take. Keeping this work in Python respects the PyTorch/audio boundary.

**Alternatives considered**:

- Add a persistent meter-session RPC. The sidecar process already stays alive and caches imported modules, so the
  added protocol state is not required for the functional requirements.
- Let TypeScript open audio devices. That would require native audio dependencies and duplicate the existing Python
  audio implementation.

**Consequences**: `INamProcessor`, `NamSidecarClient`, the sidecar server and its Python tests gain three contract
points: `level_ready`, `level_record` and cancellation coverage for the record job. Cancellation remains cooperative;
the record job must not leave a partial take behind.

### R-003: Keep the existing sidecar JSON-RPC contract in this feature

**Decision**: Define the new RPC payloads in `src/domain/backend/nam.ts`, validate them in `server.py`, and pin them
with Node and Python contract tests. The existing JSONL framing, `requestId` correlation, job IDs and protocol
version stay unchanged. This feature does not introduce the Pydantic-to-JSON-Schema-to-TypeScript generator described
in the constitution.

**Rationale**: The repository has no generated schema layer today; every existing method is hand-typed and
hand-validated. Starting a protocol-wide code-generation migration would affect jobs outside this Phase 6 completion
scope (optimization, training tools, conversion and A/B rendering) and would delay the remaining features. The new
methods follow the same existing contract and receive equivalent test coverage.

**Alternatives considered**:

- Introduce Pydantic v2 schemas, a JSON Schema step, generated TypeScript and runtime validation for every method.
  This is a valid future hardening step but is not part of the approved spec and would add a runtime dependency to the
  bundled Python runtime.
- Leave the new methods untyped. Not acceptable; both languages will declare and validate them.

**Consequence**: The sidecar schema-chain gap remains a recorded pre-existing constitution debt. It must be handled by
a separate cross-cutting spec; this feature does not claim to close it.

### R-004: Run Floor transfer in-app with an exclusive USB lease

**Decision**: Keep the pinned `floor_look.py` tool for the actual Floor transfer, but replace the Python send-window
and app-quit handover with an in-app hardware lease. The live worker keeps a persistent library/Floor runtime and a
swappable hardware-session runtime. Starting a transfer pauses and closes the hardware session, runs the tool while
the application remains open, then recreates the session. Progress and cancellation remain reachable through the page.

**Rationale**: The old handover starts a Tk window and quits Electron because the session held the USB link. The
specification requires live progress, cancellation and close cleanup, and the product must remain a single Electron
application. Releasing the session inside the worker avoids a second executable and avoids handing the user an
unsaved-changes surprise without a prompt.

**Alternatives considered**:

- Keep the app-quit handover and launch a detached helper. The page would lose live progress and cancellation, and the
  helper would have to survive the parent and provide its own UI or status channel.
- Run the tool while the live worker still holds the device. The Floor tool requires exclusive access; this cannot
  work.
- Port the tool commands to TypeScript. The submodule is the pinned hardware contract and firmware-specific; this
  would duplicate a large, actively maintained tool surface.

**Consequences**: `LiveSessionWorker` needs a persistent runtime split and a small session lifecycle state machine.
Before releasing hardware, the service must protect unsaved preset edits and reject release while a Level, optimize,
render or download job is active. After a successful, cancelled or failed transfer it reopens the session and emits
fresh state. The Python `floor_send_window.pyw` path and its test exclusion can be retired.

### R-005: Port Floor state and packs; use a streaming ZIP dependency

**Decision**: Port Floor look state, readiness, store generation, file persistence, comparison and Art-pack download
management to TypeScript. Add `yauzl` and `@types/yauzl` for streaming ZIP extraction. Use Node `fetch` with an
`AbortController`, SHA-256 verification, a staging folder and an atomic rename. Keep `floor_look.py` for `send`,
`look`, `status` and `plan`.

**Rationale**: Art-pack downloads are app data management, not ML work. The ZIP files are large (about 246 MB), so
loading the whole archive into memory is unnecessary. Streaming extraction with checksum verification and a staging
rename preserves the existing user safety guarantee.

**Alternatives considered**:

- Keep Python download helpers in the shipped runtime. That violates the slim-sidecar and one-runtime decisions.
- Use an in-memory unzip library. The large real-gear pack makes peak memory unacceptable.
- Shell out to a system unzip tool. That adds an undeclared host dependency and unsafe shell argument handling.

**Consequences**: New runtime dependencies, lockfile entries and tests for checksum mismatch, cancellation, path
filtering and staging. Download traffic remains opt-in; all other work remains offline.

### R-006: Retain Python oracle source only as unshipped developer reference

**Decision**: Remove the forced-Python mode, backend spawn, backend URL, HTTP fallback, standard test dependency and
packaged copy. The old Python session/demo/live modules may remain in `lib/legacy/src` as a developer-only reference
for parity work, but nothing in the product, build, ordinary test suite or release artifact may invoke them. Preserve
only the parity fixtures that still prove migrated output.

**Rationale**: This is the explicit choice permitted by the TODO. It keeps a reference for future parity questions
without keeping the second runtime alive. Removing the source as well would not improve the shipped product and would
make the remaining parity checks harder.

**Alternatives considered**:

- Delete all legacy source in this feature. Higher risk while new Level and Floor behavior is still being compared.
- Keep oracle-only Python as a supported test fixture. That would keep the packaging and test coupling alive.

**Consequences**: `SessionMode`, `BackendBootstrap`, `BackendProcessManager`, backend URL fields, the oracle HTTP
fallback and the legacy copy in the bundler are removed. Oracle tests are replaced by TypeScript behavior tests or
golden fixtures; Python tests that remain must target the slim worker or converter. A checkout can still use the old
tree manually, but standard commands will not find it as a runtime.

### R-007: Move exactly the worker dependency closure

**Decision**: Move the seven NAM modules used by the sidecar (`nam_convert`, `nam_level_measure`, `nam_light`,
`nam_optimize`, `nam_ab_render`, `nam_tools`, `nam_inventory`) into `sidecar/nam/`, together with their tests and
Python requirements. Do not move `nam_level.py`, `nam_level_flow.py` or `live_levels.py`; the Level orchestration and
guitar-store logic are ported to TypeScript.

**Rationale**: This is the actual import closure. Moving more would retain backend code in the worker; moving less
would leave the worker dependent on the legacy tree. `live_levels.py` is orchestration, while its audio measurement
and recording helpers belong to `nam_level_measure`.

**Alternatives considered**:

- Copy the whole `lib/legacy/src` tree. That is the current state the TODO asks to remove.
- Keep the modules in `lib/legacy/src` and copy them at build time. Checkout behavior would still depend on the legacy
  tree and make the “legacy tree absent” test weak.

**Consequences**: Module-relative roots must be corrected. In particular, training requirements must be found from
the sidecar directory in a checkout and from the bundled worker directory in a package. The sidecar must no longer
insert `lib/legacy/src` into `sys.path`. The converter stays in `lib/nam/`, and the Floor tool remains in
`lib/hx-unbound-floor/`.

### R-008: Use one Python runtime locator with no PATH fallback

**Decision**: Create one Main-process `PythonRuntimeLocator` used by the NAM worker and the Floor tool. It resolves an
explicit Python override, then the bundled runtime in a package or the repository virtual environment in a checkout.
If none is available it returns an actionable error. It never falls back to `python` or `python3` from `PATH`.

**Rationale**: The current implementation duplicates sidecar command selection in `LiveLibraryConverter` and
`TsDemoBootstrap`, and `NamSidecarClient` still contains a PATH fallback. The replacement must satisfy the constitution
and support both development and packaged layouts.

**Alternatives considered**:

- Keep the current candidates and remove only the final PATH entry. That would preserve duplicated behavior and make
  the Floor tool choose a different interpreter from the NAM worker.
- Add a global Python requirement to the application. That breaks the self-contained packaged product.

**Consequences**: The runtime locator is injectable for tests. The sidecar and Floor tool receive their executable,
script, converter and requirements paths from it. Training-tool Python resolution stays separate and remains the
existing `nam_light`/`nam_tools` search.

### R-009: Enforce file size and audit code shape without changing the lint threshold

**Decision**: Add a source-size audit test that counts physical lines. It enforces 350 lines for first-party
application source and 250 lines for Phase 2 services, main app files and Phase 4 renderer services. Use a reusable
shape-audit script to report methods over 35 lines and nesting over 2 for touched files. Keep the user-selected
ESLint `max-lines` warning at 600 as a separate lint setting rather than treating it as proof of compliance.

**Rationale**: The lint option skips blank lines and comments and cannot express the stricter SPEC target. A physical
line test is simple, deterministic and immediate. The method audit is reported separately because it is a code-review
target and can identify constructors and declarative tables that need a documented exception.

**Alternatives considered**:

- Lower the ESLint threshold to 350. That would immediately flood the repository with warnings and would overwrite the
  user's explicit choice without enforcing the physical-line rule.
- Rely on `wc -l` manually. It would not be repeatable in CI.

**Consequences**: 42 files enter the remediation inventory (30 over 350 plus 12 services between 251 and 350). The
audit must pass before final verification. Any method/nesting exception is recorded with a reason.

### R-010: Add V8 coverage and measure the specified targets

**Decision**: Add `@vitest/coverage-v8`, a `test:coverage` script, and a coverage configuration that includes
`src/domain/workbench/**` and the Phase 4 renderer services. Record uncovered cases with reasons until the 100% target
is reached or an explicit maintainer-approved exception exists.

**Rationale**: `vitest` is installed but has no coverage provider. The specification requires the target to be
measured, not inferred from a green test suite.

**Alternatives considered**:

- Use a separate instrumentation tool. It adds build complexity for no benefit; Vitest's coverage provider is native.
- Estimate coverage from test counts. That would not be verifiable.

**Consequences**: The package needs a dev dependency and the lockfile updates. The coverage report is part of the
completion evidence; tests remain behavior tests instead of source-text guards.

### R-011: Use a fixture-backed live Electron smoke only outside packaged builds

**Decision**: Add a mock-live Electron smoke by injecting a fixture worker/live session through a test-only
unpackaged hook. The fixture uses the existing synthetic live unit/catalog data. The packaged build rejects the hook.
The smoke checks both Workbench and Focus pages, live status and a Level/Floor path where practical.

**Rationale**: The current Electron smoke selects the Python oracle for one run. That dependence must disappear, but a
real Floor cannot be assumed in CI. A fixture-backed live session exercises the real Main/Preload/Renderer paths
without hiding a second production runtime.

**Alternatives considered**:

- Only keep the TypeScript demo smoke. That would not cover the live worker after the biggest changes.
- Require a physical Floor in CI. Not available in the current test environment.

**Consequences**: The test hook is available only when the app is unpackaged and is covered by a check that packaged
builds ignore it. The default smoke no longer sets `HX_UNBOUND_TS_DEMO=0`.

### R-012: Replace source-text guards and Python oracle tests at the same time as the code

**Decision**: For each changed boundary, add a behavior-level TypeScript test using the real service and a fake
adapter. For `.hlx`, session, library and USB parity tests that currently invoke Python, preserve a golden input/output
fixture and compare against that fixture. Remove Python oracle tests and probes that exercise the retired runtime; move
the remaining worker/converter tests under the slim worker or converter test roots.

**Rationale**: Source-text assertions are brittle and force the implementation to match spelling rather than behavior.
Golden fixtures retain the value of the Python comparison without requiring Python at test time.

**Alternatives considered**:

- Keep invoking the legacy tree from Node tests. That keeps the oracle as a de facto test runtime.
- Delete parity coverage entirely. That loses the strongest evidence that the TypeScript port preserved binary
  behavior.

**Consequences**: `pyproject.toml` test paths and `scripts/setup-dependencies.mjs` move with the tests and
requirements. The Node test suite must pass without `.venv` or the legacy source tree except where a test explicitly
exercises a Python worker from the sidecar directory.

### R-013: Page documentation is generated from final behavior

**Decision**: Treat docs, manuals and generated PDFs as deliverables of the feature. Update each document after the
corresponding runtime change and refresh test counts from the final verification run.

**Rationale**: The current docs still describe the oracle fallback and unwired features. A feature is not complete if a
player is instructed to use a removed mode. The TODO explicitly calls out both manuals and the PDFs.

**Alternatives considered**:

- Update docs in a later cleanup. That would allow stale instructions to exist in a signed build.
- Keep old instructions for historical context. The product manual is not a changelog; the limitation sections must
  describe current behavior.

**Consequences**: The manual HTML and both PDFs are regenerated. English and French pages are reviewed separately.
The final docs must not mention forced-oracle commands except in a clearly historical developer note.

## Parity Fixtures and Test Migration Map

| Current dependency                                                  | Replacement                                                                            |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `test/unit/backend-ir-wav.test.ts` Python WAV sample output         | Fixed golden WAV/JSON fixture and TypeScript behavior test                             |
| `test/unit/backend-library.test.ts` Python library comparison       | Golden catalog/library fixture with TypeScript assertions                              |
| `test/unit/backend-tone3000.test.ts` Python tone-session comparison | Golden state fixture and fake network/host tests                                       |
| `test/backend.test.js`, `test/backend-smoke.test.js`                | Remove with the backend process manager; replace with worker/sidecar bootstrap tests   |
| `lib/legacy/tests/test_floor_send.py`, `test_floor_send_window.py`  | TypeScript Floor service/tool-runner tests using a fake tool process; no Python window |
| `lib/legacy/tests/test_live_tools.py`, `test_floor_live.py`         | TypeScript live slot/Floor/Level behavior tests or golden parity fixtures              |
| `test/electron.test.js` oracle-selected run                         | Default demo smoke plus fixture-backed live smoke                                      |
| `lib/legacy/tests/test_nam_sidecar.py` and worker module tests      | Moved/kept under the slim worker test root and run against `sidecar/nam/`              |

## Open Questions

None. The decisions above resolve the choices the source TODO left open.
