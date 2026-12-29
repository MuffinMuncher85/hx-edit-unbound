# Implementation Plan: Phase 6 Completion and Runtime Retirement

**Branch**: `001-phase-6-completion` | **Date**: 2026-12-28 | **Spec**: [spec.md](./spec.md)

**Input**: Remaining work in `docs/TODO.md`, bounded by the outstanding acceptance criteria in `docs/SPEC.md`.

## Summary

Finish the Phase 6 migration without reopening completed phases. The work delivers four product changes: verified
A/B Hear, a live TypeScript Levels workflow, live Floor look/Art packs, and one supported runtime with no Python
session/HTTP backend. It also slims the NAM worker to its ML/audio dependency closure and pays the remaining quality
debt in file size, coverage, smoke coverage and documentation.

The live session remains the authority for Floor state, USB editing and routing. New Levels orchestration runs in the
live worker with a narrow session adapter. The NAM worker gains only audio readiness/recording RPCs. Floor look and
Art-pack orchestration becomes TypeScript, while the pinned Floor tool remains the only code that talks to the Floor's
picture store. Floor transfer runs while the application stays open by temporarily releasing and later recreating the
live hardware session.

The Python HTTP/session backend, forced-Python modes and wholesale legacy package are removed. Legacy Python source may
remain as an unshipped developer reference, but standard runtime, build and test paths do not require it.

## Technical Context

**Language/Version**: TypeScript 6.0.3 with strict mode and unchecked-index checks; Node.js 22 for supported builds and
CI (the local checkout may run a newer Node); Electron 45.8.2; React 19.3.1. The bundled Python runtime is 3.13.7;
development tooling uses the repository virtual environment and Python 3.10+.

**Primary Dependencies**: Existing `@msgpack/msgpack`, `usb`, React, Electron and Vite packages. Add `yauzl` (with
`@types/yauzl`) for streaming Art-pack extraction and `@vitest/coverage-v8` as a development dependency. Node built-ins
provide `fetch`, `AbortController`, hashing, filesystem operations and subprocess management. Python worker/runtime
packages include numpy, sounddevice, soundfile, pyusb, libusb-package, msgpack and Pillow; Torch and the NAM trainer
remain optional downloads.

**Storage**: Player data remains outside the repository: the NAM library and slot inventory, workbench preferences,
Level guitar/undo records, A/B render pairs, Floor look records and downloaded Art packs. The packaged app carries the
slim worker, converter, training requirements and pinned Floor tool. Test runs use temporary directories and never
touch real player data.

**Testing**: Vitest for pure TypeScript and service behavior; Node's test runner for Main/session integration, IPC and
Electron smokes; pytest for the slim Python worker and converter; a physical-file line audit and a shape audit for
structure targets. New coverage output is generated with the V8 provider. Hardware-dependent checks use fakes when the
Floor is absent.

**Target Platform**: macOS and Windows desktop builds. Linux remains a development/test environment, not a shipping
target.

**Project Type**: Single desktop application with three runtime layers: Electron Main/preload, React Renderer, and
processes/workers for USB and Python ML/audio work.

**Performance Goals**: Level scans, applies, undo, recordings and cancellations keep the Renderer responsive; long
Floor transfers remain cancellable while the application stays open; no raw blobs cross IPC; Art-pack downloads stream
to disk with bounded memory. The specification has no throughput benchmark beyond these interaction requirements.

**Constraints**: Internet access remains opt-in for Art packs, TONE3000 and training tools. The Floor USB link is
exclusive, so hardware access needs a lease. No process may use `shell: true` with untrusted data, and Python
executables must come from the single locator rather than `PATH`. The 350/250 physical line targets and 35-line/2-level
method targets remain acceptance criteria.

**Scale/Scope**: Five prioritized user stories, 52 functional requirements and 12 success criteria. The size audit
currently finds 42 application files outside the SPEC targets: 30 above 350 lines and 12 service/main-app files
between 251 and 350 lines. There are 56 Python test modules at baseline; only worker and converter tests should remain
in the standard Python gate.

## Constitution Check

_Gate: Must pass before Phase 0 research. Re-check after Phase 1 design._

| Principle / constraint                         | Gate                            | Plan evidence                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I. Strict process boundaries                   | PASS                            | Renderer stays UI-only; session/USB logic remains in the live worker; ML/audio stays in the NAM worker. Preload exposes no new raw filesystem or generic IPC surface. The Floor tool is a pinned external hardware program, not a second Python backend.                                               |
| II. Typed IPC, transport and sidecar contracts | PASS with tracked baseline debt | New Electron/shared shapes are typed. New worker RPCs are declared in the shared NAM interface and validated in Python. The repository does not currently have the constitution's Pydantic v2-generated schema chain; see the pre-existing gap below.                                                  |
| III. Hardware, memory and model governance     | PASS                            | No new model-loading or GPU policy is introduced. Level audio uses the existing Floor audio path and bounded jobs. Floor transfers release the live link before using it and reinstate the session after, with cancellation and cleanup.                                                               |
| IV. Pragmatic React and TypeScript             | PASS                            | Existing typed page components are reused; services and hooks hold side effects. New code follows strict TypeScript and extracts pure domain helpers instead of growing components.                                                                                                                    |
| V. Spec-first and bounded exploration          | PASS                            | This spec/plan and the later task list govern Main, preload, IPC, session, worker and security/budget changes.                                                                                                                                                                                         |
| VI. Verification gate                          | PASS with tracked baseline debt | Each phase has typecheck, lint and focused tests; Python changes add pytest; sidecar/packaging changes add contract and bundle tests; final packaged smoke is required because worker and packaging entry points change. The repository currently has no Python static-check configuration; see below. |
| Technical constraints                          | PASS                            | Security defaults are unchanged. All subprocesses use argv arrays and validated paths. The shared Python locator removes PATH fallback.                                                                                                                                                                |
| Development workflow                           | PASS                            | Contracts, fixtures, tests and docs are part of each phase, not a later cleanup.                                                                                                                                                                                                                       |

**Pre-existing compliance gaps**:

- The project does not yet have the Pydantic v2 → JSON Schema → generated TypeScript chain required by Principle II;
  the current JSONL protocol is hand-typed and hand-validated. This feature will not claim to close that gap. New RPCs
  receive explicit contracts and dual-language tests, and the full schema migration needs its own cross-cutting spec
  before it can be adopted for every method.
- The Python side has no `ruff`, `pyright` or `mypy` configuration. This feature adds pytest and contract coverage for
  the worker changes but does not introduce those tools across the existing worker. Adopting them is a separate
  baseline tooling change.

Both gaps are recorded in Complexity Tracking; neither is silently treated as satisfied.

**Post-design re-check**: the data model and contracts keep session/USB work in the live worker, keep ML/audio in the
NAM worker and add no raw IPC payloads or PATH-based process launches. The two baseline gaps remain; no new
constitutional violation is introduced by the design.

## Project Structure

### Documentation (this feature)

```text
specs/001-phase-6-completion/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── sidecar-levels.md
│   ├── floor-tool.md
│   └── session-handover.md
└── tasks.md              # generated later by /speckit-tasks
```

### Source Code (repository root)

```text
src/
├── domain/backend/live/
│   ├── levels/                         # pure Level layout, snapshot-gain, routing and undo arithmetic
│   ├── floor/                          # pure Floor state, comparison and pack models
│   ├── liveSessionService.ts           # session adapter exposed to Level orchestration
│   └── liveWorkerProtocol.ts            # worker requests, responses and handover state
├── domain/backend/nam.ts                # NAM worker interface, including Level audio RPCs
├── main/app/                            # session start-up without the Python oracle
├── main/services/
│   ├── LiveLevelsService.ts             # Level scan/apply/undo/record orchestration in the live worker
│   ├── LevelGuitarStore.ts              # local guitar recordings and active selection
│   ├── LiveFloorService.ts              # Floor state, page actions, persistence and lifecycle
│   ├── PythonRuntimeLocator.ts          # single no-PATH locator for worker and Floor tool
│   ├── floor/                           # tool runner, store, readiness, packs and seen-state readers
│   └── ...                              # split existing oversized services as they are changed
├── main/workers/
│   ├── LiveSessionWorker.ts             # persistent runtime and swappable hardware session
│   └── ...                              # USB transfer worker remains unchanged
├── renderer/
│   ├── workbench/                       # existing Levels and Library UI; split large services/components
│   └── floor_packs/                     # existing Art-pack view models; split oversized files
├── shared/                              # typed messages/contracts used by the existing page protocol
└── preload/                             # unchanged narrow API surface

sidecar/nam/
├── server.py                            # no lib/legacy sys.path; only worker modules
├── nam_convert.py
├── nam_level_measure.py
├── nam_light.py
├── nam_optimize.py
├── nam_ab_render.py
├── nam_tools.py
├── nam_inventory.py
├── requirements-dev.txt
├── requirements-train.txt
├── README.md
└── tests/

lib/nam/                                 # converter files remain here
lib/hx-unbound-floor/                    # pinned Floor tool remains here
test/
├── unit/                                # Level, Floor, A/B, sidecar and coverage tests
├── fixtures/                            # fake worker, tool, live session and parity fixtures
├── electron.test.js                     # default demo smoke, no oracle override
└── electron-live.test.js                # fixture-backed live smoke (plain Node test)
```

**Structure Decision**: Keep the existing process split. New product behavior lives in `src/main/services` modules
executed by the live worker where it needs the USB session, with pure arithmetic under `src/domain/backend/live/`.
The NAM worker owns its Python module closure under `sidecar/nam/`. `lib/nam/` and `lib/hx-unbound-floor/` retain their
external tool roles. `lib/legacy/src` is source-only developer reference and is excluded from all build inputs.

## Implementation Strategy

### Phase 0 — Contracts, fixtures and runtime foundations

1. Add shared types for Level scan/apply/undo/record data, Floor transfer/readiness state, and the worker handover
   status. Keep the existing page command/message protocol; do not add raw data channels.
2. Add the single `PythonRuntimeLocator`. Replace the duplicated command selection in the sidecar bootstrap and live
   converter. It resolves an explicit override, the bundled runtime or the checkout virtual environment; it never
   falls back to `PATH`. Use it for both the NAM worker and the Floor tool.
3. Add reusable fakes and adapters: a Level audio fake behind the NAM interface, a fake Floor tool process, a fake
   live session editor, and a test-only live-worker fixture for the Electron smoke. The fixture is rejected in
   packaged builds.
4. Freeze the parity fixtures still useful from the Python oracle before retiring its tests: `.hlx` conversion, IR/WAV,
   library/session shapes and representative Floor/Library outputs. These fixtures become the comparison source for
   the migrated TypeScript tests.
5. Add the `npm run audit:shape` source-shape command and the physical-line test baseline. Do not lower or replace the
   current ESLint `max-lines` setting; the audit addresses the stricter SPEC targets.

**Gate**: typecheck, lint and unit tests; no oracle-dependent test added. Versioned worker RPC contracts and test seams
are available to the next phases.

### Phase 1 — Slim the NAM worker

1. Move the seven-module dependency closure into `sidecar/nam/`: conversion, measurement, light training, optimizer,
   A/B rendering, training tools and inventory. Move their tests and Python requirements.
2. Remove the legacy path insertion from the worker. Correct all module-relative sizes and path assumptions, especially
   training-requirement lookup, converter lookup and the training-interpreter search. The worker must find its data
   from its own directory in a checkout and from the packaged worker directory in a bundle.
3. Update `NamSidecarClient`, the worker bootstrap, path helpers and `scripts/bundle-backend.py` to copy only the
   worker, required modules, converter, training requirements and still-required Floor-tool assets. Exclude tests and
   bytecode.
4. Update `sidecar/nam/README.md`; move the developer test path and requirements setup out of the retired legacy tree.

**Gate**: the worker starts in an isolated copy with no `lib/legacy/src`; existing conversion, measure, optimize and
render coverage passes; the bundle-layout assertion proves `lib/legacy/src` is absent. Re-run the relevant pytest
suite and a bundle-only build before proceeding.

### Phase 2 — Finish A/B Hear verification

1. Add unit coverage for source selection, cache key/reuse, matched render pairing, cancellation, player command
   selection and the refusal to play on a Floor output. Inject the player process boundary so command selection and
   failure paths are testable without audio hardware.
2. Add live-session integration coverage with a stub NAM worker and player for `listen`/`listenStop`, status fields,
   progress/notices, errors, missing-training-tools recovery and close cleanup. Repair any wiring the tests expose.
3. Confirm the offline demo offers no working Hear action and document the absence as a permanent demo limitation.
4. Validate on a real Floor and PC audio output when hardware is available; record the result and any OS limitation.

**Gate**: focused A/B tests and the existing optimizer tests pass; the live worker still emits the expected status and
notifications. No documentation claims A/B Hear is unwired.

### Phase 3 — Implement live Levels

1. Add focused audio RPCs: `level_ready` and `level_record` on the worker contract. Reuse the existing `measure` RPC
   for each snapshot. Add cancellation and cleanup assertions for recording. Keep the audio implementation in
   `nam_level_measure`.
2. Add pure Level helpers for identifying final outputs and active inputs, refusing unsupported lane-B/output
   configurations, temporary measuring routes, snapshot-controlled output Levels, trim application, undo restoration
   and record validation.
3. Add `LiveLevelsService` and narrow session methods for loading presets/snapshots, reading/writing sections,
   committing or restoring state and saving. Orchestrate scans per preset/snapshot, restore the original preset,
   snapshot, edit buffer and history in every exit path, apply trims, persist one-level undo across restarts, record
   and manage guitar takes, and support cancellation and busy state.
4. Wire the six Level page actions and status/progress/preference messages. Replace the unavailable notices. Keep the
   existing Levels UI, including its target/trim/plan calculations, as the view layer.
5. Port the guitar store and active selection shared with A/B Hear. Persist outside the repository; never use the
   legacy Python `nam_level` store. Add tests for missing recordings and missing NAM input.
6. Keep the offline demo honest: Levels remains unavailable with an explanation that it needs a Floor. Add tests for
   that state.

**Gate**: unit tests with fake meter/worker and fake USB cover scan, routing, trims, apply, undo, cancel and failure
restoration; sidecar tests cover the new RPCs; typecheck/lint/unit tests pass. Real Floor and audio-output validation is
recorded when available.

### Phase 4 — Implement Floor look and Art packs

1. Split the live worker into a persistent library/Floor runtime and a swappable hardware-session runtime. A hardware
   lease pauses the session, releases the Floor link, runs the pinned tool, and recreates the session afterwards. While
   the lease is held, page commands other than Floor/poll operations return a clear busy notice; queued messages
   remain available to the Renderer.
2. Add Floor readiness, store generation, record persistence, state comparison, seen-state reading and pack inventory
   in TypeScript. Preserve the existing file names and externally visible meanings of the handoff records.
3. Add a tool runner that invokes `floor_look.py` with the located bundled Python, argv arrays, no shell, the right
   lookup environment, JSON event streaming, timeouts and cancellation. Map `send`/`look`/`status`/`plan` events into
   page notices and Floor state. Do not launch the old Python send window or quit/relaunch the application.
4. Add Art-pack listing, download/cancel/dismiss, checksum verification, streaming extraction and atomic installation.
   Downloads use Node networking and staging directories; they never need Python. Preserve the packed/unpacked state
   and update the art settings only on successful installation.
5. Wire Floor look, `lookSave` and Art-pack page actions; emit the formal Floor messages at boot and after every
   change. Handle missing tools, developer file, HX Edit catalog, USB packages, unit busy state and read failures with
   the same actionable vocabulary as the old implementation.
6. Before releasing the hardware lease, protect unsaved preset edits and refuse release while a Level, optimization,
   render or tools job is running. On cancellation, tool failure or app close, kill/stop the child, remove partial
   temp artifacts where safe and reopen the session where the app remains open.
7. Add fake-tool tests for readiness, pack state, send/plan success/failure, cancel, settings persistence, path
   resolution and close cleanup. Preserve real-tool contract tests where they do not require a unit.

**Gate**: fake-tool and live-page integration tests pass; both the real-tool contract suite and the fake-runner suite
cover the command/event boundary; no app-quit or Python-window handover remains in the supported path. Bundle tests
still prove the tool and license data are staged.

### Phase 5 — Retire the Python oracle

1. Remove every forced-Python selector, Python session/HTTP process, backend URL state, legacy session HTTP fallback
   and oracle-only `/api/*` proxy. Keep only the TypeScript demo and live session modes, plus the existing test-only
   demo fixture if needed.
2. Delete the backend supervisor/bootstrap path and its tests. Update the application composition root, protocol
   server, IPC session controller and affected Node tests.
3. Stop the bundler from copying `lib/legacy/src` or oracle requirements. Keep only the slim worker, converter,
   training requirements, required runtime packages and Floor-tool assets. Preserve legacy Python at most as an
   unshipped developer reference; remove its ordinary test path and oracle tests.
4. Replace every oracle-dependent Node test with a TypeScript behavior test or a golden fixture. Move the remaining
   Python worker/converter tests under the slim test roots and update `pyproject.toml` and dependency setup.
5. Remove the Linux Floor-window test exclusion after the Python window/launcher code is gone. Remove the handover
   line handling that existed only for the Python backend.
6. Update platform launch scripts, bundle manifests and the startup docs to describe the one runtime.

**Gate**: standard tests pass with the legacy tree absent; a packaged layout contains no oracle modules; no supported
environment variable or configuration selects a Python profile/backend; the Node test suite no longer invokes the
legacy oracle.

### Phase 6 — Quality, coverage and documentation

1. Split the 42 over-limit files. During each feature phase, split the files being changed; this final pass covers
   remaining files. Keep responsibilities pure and extracted; move tests with code and do not hide size with comments
   or formatting.
2. Add the physical-line test for 350/250 targets and the method/nesting audit. Review every exception; avoid new lint
   suppressions. Audit the methods and nesting in files touched by this feature, not only lint output.
3. Add `test:coverage`, the V8 provider, and coverage for the workbench domain and Phase 4 services. Keep the
   `audit:shape` command as the repeatable method/nesting evidence. Reach the 100% coverage target or record each
   uncovered case with an owner-approved reason. Replace source-text guards with behavior tests where doing so is
   practical.
4. Add the fixture-backed live Electron smoke and keep both pages covered. Remove the old oracle environment selection
   from the default smoke. Verify the packaged build ignores the fixture hook.
5. Update `AGENTS.md`, `README.md`, `docs/FRONTEND.md`, `docs/CHANGES.md`, `docs/FLOOR-WORKFLOW.md`, `docs/README.md`,
   platform docs and both EN/FR manuals. Remove stale "not wired" and forced-oracle statements. Regenerate both PDFs,
   printing separately if a combined Electron print is unreliable.
6. Refresh documented test counts from the final verified suite. Remove scratch files, Python caches and pytest caches;
   leave the diff limited to this feature and do not create a commit unless explicitly requested.

**Gate**: typecheck, lint, build, Vitest, Node tests, opt-in Electron fixtures, pytest, coverage and shape audits pass;
documentation and generated PDFs describe the same feature set.

### Phase 7 — Packaging and release smoke

Because this feature changes the worker entry point and package contents, run a packaged verification on macOS and
Windows. Build with the repository packaging scripts, inspect the resource tree for the slim-worker/Floor-tool shape,
launch the installed app with isolated user data and confirm both Workbench and Focus pages plus the worker startup.
Do not treat a checkout-only test as packaging evidence. Hardware-dependent validation remains conditional and must
be recorded as a limitation when a Floor is unavailable.

## Dependency Order

1. Foundation and contracts (Phase 0) block all implementation changes.
2. Slim worker (Phase 1) comes before Levels RPCs and final packaging.
3. A/B verification (Phase 2) and Levels (Phase 3) can run in parallel after foundations; A/B can start immediately.
4. Floor (Phase 4) starts after the session/orchestration boundary survives the Level changes, because it introduces
   the hardware lease.
5. Oracle retirement (Phase 5) starts only after A/B, Levels and Floor are no longer dependent on the legacy path.
6. Quality and documentation (Phase 6) runs incrementally and closes at the end.
7. Packaging/release smoke (Phase 7) closes the feature after the package contents are final.

## Risks and Mitigations

| Risk                                                                                        | Mitigation                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Releasing the USB link for a long Floor send loses unsaved edits or leaves the app unusable | Require an explicit unsaved-edit decision before the lease; block release while other jobs run; show a clear transfer state; recreate the live session and emit fresh state on completion.        |
| Sidecar module move breaks implicit paths or training-tool downloads                        | Add checkout and isolated-package tests; make converter, requirements and training-python lookup explicit/injected; keep the package-layout assertions.                                           |
| Floor tool events or cancellation vary by tool version                                      | Pin the tool contract, validate the minimum contract during readiness, and keep real-tool contract tests plus a fake runner for UI state transitions.                                             |
| Golden fixtures drift from code without a source oracle                                     | Store fixtures as checked-in inputs/outputs, identify their origin and revision, and compare behavior rather than regenerating them in the normal suite.                                          |
| Coverage and file-size targets expand into an unbounded refactor                            | Use the measured 42-file inventory, split only by cohesive responsibility, and require each extracted unit to stay covered; record approved exceptions rather than weakening the target silently. |
| CI has no Floor/display                                                                     | Always keep deterministic fake tests; schedule hardware validation when available and record skipped physical checks explicitly.                                                                  |
| Packaging changes fail only on one OS                                                       | Run both supported packaging targets in the release/milestone workflow; bundle-composition tests run on every change.                                                                             |
| Existing sidecar schema debt                                                                | Keep new contracts typed and tested, record the gap in Complexity Tracking, and require a separate schema-generation spec before claiming full Principle II compliance.                           |
| Python static-check tooling is absent                                                       | Keep the existing pytest evidence plus the new worker contract tests; track adoption of ruff/type checking as baseline tooling work rather than claiming it passed.                               |

## Complexity Tracking

| Gap / added complexity                                                                                                       | Why needed                                                                                                                                                                                            | Simpler alternative rejected because                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sidecar messages still use hand-written contracts instead of the constitution's Pydantic v2 → JSON Schema → TypeScript chain | The cross-cutting schema migration would touch every existing worker method and is outside the approved Phase 6 completion scope. New RPCs still get explicit TypeScript and Python validation/tests. | Shipping new methods without contracts is unsafe; a full protocol rewrite would block the remaining features and expand this feature beyond its spec.                        |
| Python worker has no ruff/pyright/mypy gate                                                                                  | The repository has never configured those tools; this feature preserves the approved verification scope and adds focused pytest coverage for the changed worker.                                      | Stopping the remaining feature work to adopt static checking across the worker would expand the feature beyond its spec; treating pytest as a type check would be dishonest. |
