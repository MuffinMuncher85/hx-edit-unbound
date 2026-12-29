---
description: "Task list for Phase 6 Completion and Runtime Retirement"
---

# Tasks: Phase 6 Completion and Runtime Retirement

**Input**: Design documents from `/specs/001-phase-6-completion/`

**Prerequisites**: [plan.md](./plan.md) (required), [spec.md](./spec.md) (required for user stories), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/)

**Tests**: Required by the feature specification's automated coverage requirements. Test tasks appear before their implementation tasks within each story.

**Organization**: Tasks are grouped by user story so each story has an independent test path. Setup and foundational work block all stories. Constrained data-model fields are cited inline as `data-model.md: Entity.field`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on an incomplete task)
- **[Story]**: User story label (`US1` through `US5`) for story-phase tasks; setup, foundation and final polish phases carry no story label.
- Every task includes the exact file path(s) it changes.

## Path Conventions

The app is a single Electron project at the repository root: `src/main/`, `src/preload/`, `src/renderer/`, `src/shared/`, `src/domain/`, `sidecar/nam/`, `test/`, `scripts/` and `docs/`. Python oracle source under `lib/legacy/src/` remains developer reference only; it is not a runtime path.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Add the dependencies, fixtures and audit tooling required by the feature.

- [x] T001 Add `yauzl`, `@types/yauzl` and `@vitest/coverage-v8` to `package.json`/`package-lock.json` and add the `test:coverage` and `audit:shape` scripts to `package.json`.
- [x] T002 [P] Freeze checked-in parity fixtures for `.hlx` conversion, IR/WAV, library/session shapes and representative Floor/Library outputs under `test/fixtures/parity/`, and record the oracle revision and generation commands in `test/fixtures/parity/README.md`.
- [x] T003 [P] Add `scripts/audit-shape.mjs` and `config/shape-baseline.json` to report physical line counts, methods longer than 35 lines and nesting deeper than 2, baselining the measured 42-file inventory from `research.md`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Establish the single Python runtime boundary, slim the NAM worker, remove the worker's dependence on the legacy tree and provide shared test seams for every story.

**Critical**: No user story implementation starts until this phase is complete.

- [x] T004 [P] Implement the single no-PATH `PythonRuntimeLocator` in `src/main/services/PythonRuntimeLocator.ts` and add `test/unit/python-runtime-locator.test.ts`; resolve explicit override, bundled runtime and checkout virtual environment into `PythonRuntime.command`, `PythonRuntime.script`, `PythonRuntime.cwd`, `PythonRuntime.converter`, `PythonRuntime.requirements` and `PythonRuntime.source` (data-model.md). No candidate may come from a bare `python`/`python3` PATH lookup.
- [x] T005 Wire `PythonRuntimeLocator` into `src/main/services/NamSidecarClient.ts`, `src/main/services/LiveLibraryConverter.ts` and `src/main/app/TsDemoBootstrap.ts`; remove duplicated interpreter selection and PATH fallback, and update `test/unit/nam-bootstrap-paths.test.ts`.
- [x] T006 Move the seven worker modules `nam_convert.py`, `nam_level_measure.py`, `nam_light.py`, `nam_optimize.py`, `nam_ab_render.py`, `nam_tools.py` and `nam_inventory.py` (and any transitive helper modules) from `lib/legacy/src/` to `sidecar/nam/`; keep the converter in `lib/nam/` and the Floor tool in `lib/hx-unbound-floor/`.
- [x] T007 Move the worker/converter Python tests that cover those modules into `sidecar/nam/tests/`; move `lib/legacy/requirements-dev.txt` and `lib/legacy/requirements-train.txt` to `sidecar/nam/`; update test imports, `pyproject.toml` test roots and `scripts/setup-dependencies.mjs` so the slim worker suite can run without the legacy tree (FR-040, FR-043).
- [x] T008 Remove the `lib/legacy/src` path insertion from `sidecar/nam/server.py`; resolve the converter, renderer, training requirements and training-tool lookup from the sidecar/checkout directories; add `sidecar/nam/tests/` startup tests that copy only the worker and its assets, prove startup with the legacy tree absent, and update `sidecar/nam/README.md` (FR-039, FR-040, FR-043).
- [x] T009 Update `scripts/bundle-backend.py` to stage only `sidecar/nam/`, its requirements, `lib/nam/`, `lib/hx-unbound-floor/` and the required runtime packages; remove the `lib/legacy/src` copy, name those sections and their source revisions in `build/backend/manifest.json`, and add `test/unit/phase6-bundle-layout.test.ts` asserting the packaged layout contains every worker/tool file and no legacy session, demo, HTTP or catalog tree (FR-030, FR-031, FR-033, FR-042).
- [x] T010 [P] Extend `test/unit/fixtures/liveSessionFixture.ts` and add `test/unit/fixtures/fakeNamProcessor.ts` as scriptable fakes for Level jobs, measure/readiness/record/render jobs, mutable edit-buffer/routing/snapshot/undo state and fault injection (FR-009, FR-022).
- [x] T011 Add `test/unit/source-shape.test.ts` to enforce the physical-line and method-shape baseline from `config/shape-baseline.json`, including the 350-line ceiling and 250-line service target.

**Checkpoint**: The locator, slim worker, fake test seams and audit baseline are in place; all user stories can proceed without the legacy Python runtime.

---

## Phase 3: User Story 1 - Complete live Levels on the Floor (Priority: P1) MVP

**Goal**: Deliver the full live Levels workflow: scan, trims, apply, undo, record/remove guitar, cancel, busy state and restoration behavior.

**Independent Test**: With a fake Floor session, fake speaker/measurement worker and saved test guitar files, run scan, apply, undo, cancel, record/remove and failure-restoration flows without hardware; verify the offline demo withholds Levels.

### Tests for User Story 1

- [x] T012 [P] [US1] Add Python contract tests in `sidecar/nam/tests/test_level_audio.py` for `level_ready` and `level_record`: dependency/device failures, seconds bounds, absolute `keepPath`, exactly-once results, cooperative cancellation and no partial kept WAV (contracts/sidecar-levels.md).
- [x] T013 [P] [US1] Extend `test/unit/nam-sidecar-client.test.ts` for `levelReady`/`levelRecord` mapping, JSONL framing, request-id correlation, validation failures, cancellation and single final responses (contracts/sidecar-levels.md).
- [x] T014 [P] [US1] Add `test/unit/backend-live-levels.test.ts` for pure Level logic: active inputs/final outputs, unsupported lane-B or controller refusal, USB 7/8 to USB 1/2 routing, snapshot trim/clamp arithmetic and undo restore (data-model.md: LevelScanRequest, LevelRow, LevelUndoRecord, LevelUndoPreset).
- [x] T015 [P] [US1] Add `test/unit/level-guitar-store.test.ts` for legacy single-take migration, `LevelGuitar.id`, `LevelGuitar.name`, `LevelGuitar.peak`, `LevelGuitar.when`, `LevelGuitar.file`, name bounds, duplicate names, missing/corrupt WAV rejection, active selection and isolated temporary storage (data-model.md).
- [x] T016 [US1] Add `test/unit/live-levels-service.test.ts` with fake session/measurement worker covering scan rows and progress, apply, undo across restart, record/remove/select, busy rejection, cancel and restoration after failure (data-model.md: Level state machine).
- [x] T017 [P] [US1] Add `test/unit/live-levels-wiring.test.ts` and update `test/unit/backend-session-demo.test.ts`: the six Level actions no longer return unavailable, status/preferences/progress reach the page, close cleanup runs, and the offline demo explains that Levels needs a Floor.

### Implementation for User Story 1

- [x] T018 [US1] Define Level contracts and state types in `src/domain/backend/live/levels/types.ts` for `LevelSource` (`kind`, `path`, `name`, `start`, `seconds`, `peak`), `LevelScanRequest` (`presets`, `snapshots`, `signal`), `LevelRow` (`preset`, `setlist`, `name`, `snapshot`, `snapName`, `lufs`, `peak`, `level`, `note`, `applied`), `LevelUndoRecord` (`saved`, `when`, `presets`), `LevelUndoPreset` (`dsp`, `place`, `added`, `old`, `current`) and the Level state machine (data-model.md; FR-011-FR-019).
- [x] T019 [P] [US1] Implement `src/domain/backend/live/levels/analysis.ts` for final-output and active-input identification, no-final-output/no-active-input refusal, lane-B and unsupported output-Level controller refusal, with player-readable reasons (FR-014).
- [x] T020 [P] [US1] Implement `src/domain/backend/live/levels/plan.ts` for the temporary USB 7/8 input and USB 1/2 output route, snapshot-controlled Level math, trim clamp/reject, LevelRow stable keys and LevelUndoPreset restore/current arithmetic; honor `LevelUndoPreset.dsp`, `.place`, `.added`, `.old` and `.current` (data-model.md; FR-012-FR-017).
- [x] T021 [US1] Implement `src/main/services/LevelGuitarStore.ts` for the shared guitar store: persist `level-guitars.json` as `{ guitars, last }`, migrate the legacy single take, validate names/files and peaks, and write `LevelGuitar.id`, `.name`, `.peak`, `.when`, `.file` (data-model.md; FR-001, FR-018-FR-019).
- [x] T022 [US1] Add `level_ready` and `level_record` to `sidecar/nam/nam_level_measure.py` and dispatch them in `sidecar/nam/server.py`: verify numpy/sounddevice/soundfile and Floor devices, record 1-30 seconds, optionally keep a two-second absolute-path excerpt, emit progress, cancel cooperatively and remove partial output (contracts/sidecar-levels.md; FR-012, FR-018, FR-020).
- [x] T023 [US1] Extend `src/domain/backend/nam.ts` and `src/main/services/NamSidecarClient.ts` with `levelReady`/`levelRecord`, job options, cancellation and runtime-locator wiring, and split the client as needed to meet its line target (contracts/sidecar-levels.md; data-model.md: PythonRuntime.requirements; FR-020, FR-041).
- [x] T024 [US1] Add the narrow Level session boundary in `src/domain/backend/live/levels/session.ts` and implement it in `src/main/services/LiveLevelsSession.ts` over `LiveHost`/Editor for preset and snapshot loading, section reads/writes, routing, edit-buffer and undo-history capture/restore, commit and save (data-model.md: LevelUndoPreset fields and Level state machine; FR-012-FR-017).
- [x] T025 [US1] Implement `src/main/services/LiveLevelsService.ts` scan orchestration: selected presets and snapshots, current preset processed last, active source selection, per-snapshot `measure`, `LevelRow` fields and progress, and restoration of routing/preset/snapshot/edit buffer/history on success, cancel and failure without saving (data-model.md: LevelScanRequest, LevelRow, LevelSource and Level state machine; FR-011-FR-013, FR-015, FR-019-FR-020, FR-022).
- [x] T026 [US1] Implement apply and undo in `src/main/services/LiveLevelsService.ts`: change only chosen outputs/snapshots, use snapshot control only when needed, clamp or reject unsupported trims, keep single-preset apply unsaved, save each changed preset for multi-preset apply, report any refused save, persist one `LevelUndoRecord` and support Undo Last across restart by restoring `LevelUndoRecord.saved`, `.when`, `.presets` and clearing only after complete restore (data-model.md; FR-016-FR-017, FR-022).
- [x] T027 [US1] Implement guitar actions and source selection in `src/main/services/LiveLevelsService.ts`: audio readiness, countdown recording, duplicate-name replacement, select/remove, persistence through `LevelGuitarStore`, active guitar preference then usable NAM input, and actionable errors for missing sources (data-model.md: LevelSource and LevelGuitar; FR-011, FR-018-FR-020).
- [x] T028 [US1] Wire `levelScan`, `levelApply`, `levelUndo`, `levelGuitar`, `levelGuitarRemove` and `levelCancel` through `src/main/services/LiveSlotActions.ts` and `src/main/services/LiveSlotService.ts`; remove every Levels unavailable notice and publish busy/progress/status/preferences messages and close cleanup (FR-010, FR-019).
- [x] T029 [US1] Keep the offline demo Levels workflow unavailable with a Floor-needed explanation in `src/domain/backend/session/demoSessionService.ts`, and update the matching check in `test/unit/backend-session-demo.test.ts` (FR-021).
- [x] T030 [US1] Enforce the single Level operation state machine in `src/main/services/LiveLevelsService.ts` and expose active-job/abort hooks for the later Floor hardware lease: one scan/apply/undo/record at a time, busy notices, cooperative cancel/close, routing cleanup and no partial completion (data-model.md: Level state machine; contracts/session-handover.md; FR-019).

**Checkpoint**: Levels is usable and independently testable through the fake live session; User Story 1 is the MVP.

---

## Phase 4: User Story 2 - Trust A/B Hear in the live session (Priority: P2)

**Goal**: Prove and harden the existing A/B Hear implementation with source, cache, playback, refusal, cancellation, training-tools recovery and demo coverage.

**Independent Test**: Use a fake sidecar renderer/player and the live optimizer/session wiring to verify source choice, cached-pair reuse, playback order, Floor-output refusal, missing-tools recovery, cancellation and close cleanup.

### Tests for User Story 2

- [x] T031 [P] [US2] Add `test/unit/live-listen-source.test.ts` for `ListenSource.kind`, `.path`, `.name`, `.start`, `.seconds`, `.peak`, saved-guitar-then-NAM selection, cache-key inputs, incomplete/unreadable `ListenPair` rejection, bounded pruning and `ListenPair.identity`, `.capture`, `.version`, cache key, original/pedal paths and match metadata (data-model.md).
- [x] T032 [P] [US2] Add `test/unit/live-listen-player.test.ts` for PC command selection on macOS/Windows/Linux, injected command/output detection, known Floor output refusal, stop and failed playback (FR-004-FR-005, FR-008).
- [x] T033 [P] [US2] Add `test/unit/live-listen-service.test.ts` for render versus cached pair, original-then-optimized order, progress/source/listening status, all `ListenState.id`, `.key`, `.running`, `.source`, `.which`, `.playing`, `.error` and progress fields, clearing the state after completion or stop, cancellation, close cleanup and missing-training-tools pending requests (data-model.md; FR-001-FR-006, FR-008).
- [x] T034 [P] [US2] Add `test/unit/live-listen-wiring.test.ts` through `LiveOptimizeService` and `LiveSlotService` for `listen`/`listenStop` routing, status and notices, errors, installation retry and close cleanup (FR-005-FR-009).

### Implementation for User Story 2

- [x] T035 [US2] Refactor `src/main/services/LiveListenSource.ts` to use the shared `LevelGuitarStore` and LevelSource rules, remove duplicated guitar migration, and keep NAM input discovery; preserve the LevelGuitar and ListenSource rules in `data-model.md` (FR-002).
- [x] T036 [US2] Harden `src/main/services/LiveListenService.ts` to reject incomplete/corrupt cached pairs, regenerate when source/capture/version inputs change, report `ListenState` progress, source and playing side, and remove temporary artifacts on close (data-model.md: ListenPair, ListenState; FR-003-FR-005).
- [x] T037 [US2] Make `src/main/services/LiveListenPlayer.ts` command selection and output detection injectable, refuse a known Floor output before spawning any playback command, and allow the selected PC output when the system output cannot be identified as the Floor (data-model.md: ListenState/playback rule; FR-004, FR-008).
- [x] T038 [US2] Ensure training-tools recovery in `src/main/services/LiveOptimizeService.ts` reuses a single pending Hear request after installation without starting a second render, preserving notice/status behavior (FR-006, FR-009).
- [x] T039 [US2] Keep A/B Hear absent from the offline demo with an actionable explanation, add the permanent demo limitation to `docs/OPTIMIZE-AB.md`, and cover it in `test/unit/backend-session-demo.test.ts` (FR-007).

**Checkpoint**: A/B Hear is covered end to end and its deliberate demo limitation is explicit.

---

## Phase 5: User Story 3 - Use Floor look and Art packs from the live session (Priority: P2)

**Goal**: Port Floor look, readiness, persistence, Art packs and transfer orchestration into the live runtime while the pinned Floor tool performs the actual transfer under a hardware lease.

**Independent Test**: Drive the live session against a fake Floor tool process and isolated settings; verify readiness, look persistence, pack download/cancel/dismiss, send/apply events, busy rejection, cancellation, resume and close cleanup.

### Tests for User Story 3

- [x] T040 [US3] Add the fake Floor tool process and fixtures under `test/fixtures/floor-tool/` with JSON `progress`/`done`/`look`/`status`/`error`/`cancelled` events and failure/cancellation modes; add `test/unit/floor-readiness.test.ts` for missing tool/contract/developer file/HX Edit resources/USB packages and the status-only readiness exception (data-model.md: FloorReadiness.ready, `.missing`; contracts/floor-tool.md).
- [x] T041 [P] [US3] Add `test/unit/floor-tool-runner.test.ts` for argv-only launch through the locator, `HX_LIVE_JSON`/`HX_EDIT_RES`/`PYTHONIOENCODING` environment, JSON event parsing, final-event/exit reconciliation, action timeouts and cooperative cancel then child kill (contracts/floor-tool.md).
- [x] T042 [P] [US3] Add `test/unit/floor-packs.test.ts` for pack identity/state, streaming ZIP extraction, SHA-256/size verification, staging/atomic install, path filtering, one download at a time, cancel/dismiss and checksum failure preserving the previous pack (data-model.md: FloorPack.identity, `.in_use`, `.pc`, `.floor`, source/destination; FloorPackDownload.variant, `.done`/`.total`, `.running`, `.stop`/cancellation, `.error`, `.count`, `.folder`).
- [x] T043 [P] [US3] Add `test/unit/live-worker-lease.test.ts` for persistent-runtime versus hardware-session lifetime, the `held` -> `releasing` -> `released` -> `tool-running` -> `resuming` -> `held`/`failed` state machine, poll during a lease, rejected edits and failed-resume retry (data-model.md: LiveWorkerRuntime and hardware lease states; contracts/session-handover.md).
- [x] T044 [US3] Add `test/unit/live-floor-service.test.ts` with fake tool and session for boot/changed Floor messages, `floor`/`lookSave`/Art-pack actions, readiness, progress, busy rejection while Level/optimization jobs run, cancellation and close cleanup (data-model.md: FloorLookSettings, FloorPack, FloorTransfer).

### Implementation for User Story 3

- [x] T045 [US3] Define Floor contracts in `src/domain/backend/live/floor/types.ts` for `FloorLookSettings` (showGearAs/realNames, real-gear picture folder/variant, floorLook scene/theme, developer-file path, tool path and full-size capture-art source), `FloorReadiness.ready`/`.missing`, `FloorPack.identity`/`.in_use`/`.pc`/`.floor`/source/destination, `FloorPackDownload.variant`/`.done`/`.total`/`.running`/`.stop`/`.error`/`.count`/`.folder`, `FloorTransfer.action`/`.state`/`.progress`/`.recordPath`/`.error` and the transfer/lease events (data-model.md).
- [x] T046 [US3] Implement persistent Floor records and readiness under `src/main/services/floor/`: `floor-send.json`, `floor-sent.json`, `floor-look.json`, `floor-seen.json`, `floor-sent.json.partial` and `<record>.cancel`; use defensive reads, atomic sibling writes, store generation, comparison, seen-state reading and the ordered `FloorReadiness.missing` list while preserving `data-model.md` file meanings (FR-024-FR-025).
- [x] T047 [US3] Implement Floor state persistence and boot/change messages in `src/main/services/LiveFloorService.ts`: load and persist all `FloorLookSettings` keys, report `FloorPack` and look state, and emit the formal `floor` message at boot and after every relevant change (data-model.md: FloorLookSettings, FloorPack; FR-023-FR-024).
- [x] T048 [US3] Implement `src/main/services/floor/FloorToolRunner.ts` with `PythonRuntimeLocator`, validated argv arrays and no shell, pinned-tool contract checks, JSON event streaming, timeout handling, `FloorTransfer.recordPath` writing, final-event/exit reconciliation and `.cancel` then child-kill cancellation; map every `FloorTransfer.action`, `.state`, `.progress`, `.recordPath` and `.error` field (contracts/floor-tool.md; data-model.md; FR-027-FR-029).
- [x] T049 [US3] Implement Art-pack listing and downloads in `src/main/services/floor/FloorPacks.ts` with Node `fetch`/`AbortController`, `yauzl` streaming extraction, SHA-256/size verification, staging plus atomic install, path filtering and one-download/cancel/dismiss state; bridge `FloorPack` and `FloorPackDownload` fields (data-model.md; FR-026).
- [x] T050 [US3] Split `src/main/workers/LiveSessionWorker.ts` into a persistent library/Floor runtime and a swappable hardware session; add the lease state machine and protocol fields, keep `poll` available during a lease, reject hardware-session mutations, recreate and sync the session without a renderer reload, and surface failed recreation visibly (data-model.md: LiveWorkerRuntime and lease states; contracts/session-handover.md; FR-027-FR-028, FR-030).
- [x] T051 [US3] Implement lease release preconditions in `src/main/services/LiveFloorService.ts` and `src/main/workers/LiveSessionWorker.ts`: require an explicit save/discard/cancel decision for unsaved edits, refuse release while a Level, optimizer, A/B render or training-tools job is active, consume the Level active-job/abort hooks from T030, and show the live-editing pause notice (contracts/session-handover.md; FR-019, FR-027-FR-029).
- [x] T052 [US3] Wire `floor`, `lookSave` and Art-pack page actions through `src/main/services/LiveSlotActions.ts`, `src/main/services/LiveSlotService.ts` and `src/domain/backend/live/livePortActions.ts` to `LiveFloorService`, replacing unavailable notices and emitting boot/changed Floor state (FR-023, FR-027-FR-028).
- [x] T053 [US3] Make cancellation, worker close and app quit stop the Floor child in `src/main/services/floor/FloorToolRunner.ts` and `src/main/workers/LiveSessionWorker.ts`, remove staging/partial artifacts safely, and prevent any success message after cancellation; keep failed resume visible and retryable (contracts/floor-tool.md, contracts/session-handover.md; FR-028).

**Checkpoint**: Floor look and Art packs work in the live session against the fake tool while the pinned tool remains the only hardware transfer implementation.

---

## Phase 6: User Story 4 - Give players one runtime and one supported feature set (Priority: P2)

**Goal**: Remove the forced-Python runtime, backend spawn/URL/HTTP fallback, oracle test dependencies and shipped legacy tree while preserving developer-only parity references.

**Independent Test**: Start default demo and live with no override; run the standard suites with `lib/legacy/src` absent; inspect the bundle layout and packaged resources for zero legacy session/demo/HTTP/catalog modules.

### Tests for User Story 4

- [x] T054 [P] [US4] Replace the Python-invoking comparisons in `test/unit/backend-ir-wav.test.ts`, `test/unit/backend-library.test.ts` and `test/unit/backend-tone3000.test.ts` with behavior assertions over the checked-in `test/fixtures/parity/` goldens; no standard test may spawn `.venv/bin/python` (FR-034-FR-035).
- [x] T055 [P] [US4] Update `test/electron.test.js` to launch the default app without `HX_UNBOUND_TS_DEMO=0`; update `test/unit/session-mode.test.ts` and add `test/unit/phase6-runtime.test.ts` proving default demo/live startup spawns no Python session or HTTP process and no forced-Python selector remains (FR-031-FR-032, FR-034, FR-038).

### Implementation for User Story 4

- [x] T056 [US4] Remove the `python` session mode and the `HX_UNBOUND_FORCE_PYTHON`/`HX_UNBOUND_TS_DEMO=0` selection from `src/main/app/SessionMode.ts` and `src/main/app/Application.ts`; keep only TypeScript demo/live and update `test/unit/session-mode.test.ts` (FR-031-FR-032).
- [x] T057 [US4] Delete `src/main/app/BackendBootstrap.ts` and `src/main/services/BackendProcessManager.ts`; remove their use from `src/main/app/Application.ts`, `src/main/app/ResourceSetup.ts`, `src/main/bootstrap.ts`, `src/main/app/TsDemoBootstrap.ts` and `src/main/app/TsLiveBootstrap.ts`; delete `test/backend.test.js` and `test/backend-smoke.test.js` (FR-031, FR-037).
- [x] T058 [US4] Remove backend URL state and the legacy HTTP fallback/proxy from `src/main/services/AppProtocolService.ts`, `src/main/ipc/SessionIpcController.ts` and their composition in `src/main/app/Application.ts`; update `test/app-protocol.test.js`, `test/unit/session-ipc-controller.test.ts` and `test/unit/demo-api.test.ts` (FR-031).
- [x] T059 [US4] Retire oracle-dependent tests and probes from the standard suites: remove `lib/legacy/tests` coverage that exercises the retired session/runtime and obsolete `*_probe.cjs` helpers, while retaining `lib/legacy/tests/test_floor_capture_set_contract.py` as an opt-in real-tool developer check (FR-034-FR-035).
- [x] T060 [US4] Point `pyproject.toml`, `scripts/setup-dependencies.mjs`, `.github/workflows/tests.yml` and `test/layout.test.js` at the slim sidecar test roots and remove oracle package/setup requirements; the standard commands must pass without `lib/legacy/src` (FR-034, FR-039-FR-043, FR-051).
- [x] T061 [US4] Delete the Python Floor send-window path (`lib/legacy/src/floor_send_window.pyw`, its send-window tests and the Linux-only exclusion/launcher command) and remove backend handover event/line handling from the supported tree; the pinned Floor tool is reached only through the TypeScript runner (FR-027, FR-037).
- [x] T062 [US4] Remove obsolete `.venv`/PATH Python candidate helpers and oracle bootstrap tests from `src/main/services/paths.ts`, `src/main/services/NamSidecarClient.ts` and `test/paths.test.js`; the locator is the only interpreter-selection path (FR-041).

**Checkpoint**: No supported startup, standard test, build or package path invokes the legacy Python session/HTTP backend.

---

## Phase 7: User Story 5 - Trust the verification record and documentation (Priority: P3)

**Goal**: Bring every oversized file and method under the SPEC targets, generate coverage, add the live Electron smoke, and update current-product docs and both manuals.

**Independent Test**: Run the shape/coverage audits and the full verification gates, then inspect both manuals and generated PDFs against the final runtime and feature behavior.

**Split rule**: For every split task below, move affected tests with the extracted units, update source-text guard assertions in the same change, keep responsibilities cohesive, and do not hide line counts with comments, blank lines or suppressions.

- [x] T063 [P] [US5] Split the main app/composition group to the 250-line service target: `src/main/app/Application.ts`, `src/main/services/paths.ts`, `src/main/services/DemoCatalogLoader.ts` and `src/main/services/LibraryDialogService.ts` (FR-044).
- [x] T064 [P] [US5] Split the main library/sidecar group to the 250-line service target: `src/main/services/LibraryRepository.ts` and `src/main/services/NamSidecarClient.ts` (FR-044).
- [x] T065 [P] [US5] Split the main live-service group to the 250-line service target: `src/main/services/LiveSlotActions.ts`, `src/main/services/LiveSlotService.ts`, `src/main/services/LiveListenService.ts`, `src/main/services/LiveListenSource.ts`, `src/main/services/LiveOptimizeService.ts`, `src/main/services/LiveSessionWorkerClient.ts` and `src/main/services/LiveVersionJobs.ts` (FR-044).
- [x] T066 [P] [US5] Split the renderer inspector/chain/library service group to the 250-line service target: `src/renderer/workbench/services/InspectorViewModels.ts`, `src/renderer/workbench/services/InspectorService.ts`, `src/renderer/workbench/services/ChainService.ts`, `src/renderer/workbench/services/LibraryService.ts` and `src/renderer/workbench/services/Tone3000Service.ts` (FR-044).
- [x] T067 [P] [US5] Split the renderer layout/Levels/preset-services group to the 250-line service target: `src/renderer/workbench/services/LayoutViewService.ts`, `src/renderer/workbench/services/LayoutViewModels.ts`, `src/renderer/workbench/services/LevelsService.ts`, `src/renderer/workbench/services/LevelsViewModel.ts`, `src/renderer/workbench/services/PresetNavigationService.ts`, `src/renderer/workbench/services/PresetNavigationViews.ts`, `src/renderer/workbench/services/PresetNavigationFlow.ts` and `src/renderer/workbench/services/PresetNavigationViewService.ts` (FR-044).
- [x] T068 [P] [US5] Split `src/renderer/workbench/services/FloorLookService.ts` to the 250-line service target (FR-044).
- [x] T069 [P] [US5] Split the library view component group to the 350-line ceiling: `src/renderer/workbench/components/views/library/LibrarySlotsTab.tsx`, `LibraryVersions.tsx`, `LibraryCapturesTab.tsx` and `LibraryDialogs.tsx` (FR-044).
- [x] T070 [P] [US5] Split the workbench/focus view component group to the 350-line ceiling: `src/renderer/workbench/WorkbenchFacade.ts`, `src/renderer/workbench/components/chain/WorkbenchBoard.tsx`, `src/renderer/focus/components/FocusLookPanel.tsx` and `src/renderer/workbench/components/views/LevelsView.tsx` (FR-044).
- [x] T071 [P] [US5] Split `src/renderer/floor_packs/packs-view.ts` to the 350-line ceiling (FR-044).
- [x] T072 [P] [US5] Split the session/live domain group to the 350-line ceiling: `src/domain/backend/session/sessionBase.ts`, `src/domain/backend/live/liveSessionService.ts` and `src/domain/backend/live/liveNativePort.ts` (FR-044).
- [x] T073 [P] [US5] Split the remaining domain group to the 350-line ceiling: `src/domain/backend/tone3000/session.ts`, `src/domain/backend/usb/editor.ts` and `src/domain/backend/catalog/focusCatalog.ts` (FR-044).
- [x] T074 [US5] Remove the 42 baseline allowances from `config/shape-baseline.json` and make `test/unit/source-shape.test.ts` fail on any new file above the 350-line ceiling or service above the 250-line target, without lowering the existing 600-line ESLint `max-lines` setting (FR-044).
- [x] T075 [P] [US5] Configure the V8 coverage provider in `config/vitest.config.ts` for `src/domain/workbench/**` and the Phase 4 renderer services, and verify `npm run test:coverage` emits the target report (FR-046).
- [x] T076 [US5] Run the coverage report, add missing behavior tests, replace brittle source-text guards where practical, and reach the 100% target or record each uncovered case with a reason in `specs/001-phase-6-completion/verification.md` (FR-045-FR-046).
- [x] T077 [US5] Run `npm run audit:shape` over all files touched by this feature, fix every method longer than 35 lines and every conditional nesting deeper than 2, and record any unavoidable exception with a reason in `specs/001-phase-6-completion/verification.md` (FR-045).
- [x] T078 [US5] Add an unpackaged-only synthetic live fixture hook in `src/main/app/LiveFixture.ts` (wired from `Application.ts`) and `test/unit/live-fixture.test.ts` proving the hook is unreachable when `app.isPackaged` (FR-047).
- [x] T079 [US5] Add the fixture-backed live Electron smoke in `test/electron-live.test.js`: boot both Workbench and Focus pages with the mock live path, exercise live status and the Level/Floor surfaces where practical, assert zero console errors, skip gracefully without display/resources, and update `test/electron-ts-demo.test.js`/default smoke only where the new fixture requires it (FR-047).
- [x] T080 [US5] Update `AGENTS.md`, `README.md`, `docs/README.md`, `docs/FRONTEND.md`, `docs/CHANGES.md`, `docs/FLOOR-WORKFLOW.md`, `docs/OPTIMIZE-AB.md`, `docs/FLOOR-SETUP.md`, `docs/README-MACOS.md`, `docs/README-WINDOWS.md` and any current-product claim in `docs/SPEC.md` to describe A/B Hear, Levels, Floor look/Art packs and the single runtime; remove forced-Python instructions, backend-spawn claims and "not yet wired" statements (FR-048).
- [x] T081 [US5] Update `docs/guide/manual-en.html` and `docs/guide/manual-fr.html` for the final A/B, Levels, Floor look/Art-pack and one-runtime behavior, then regenerate `docs/guide/HX-Edit-Unbound-Manual-EN.pdf` and `docs/guide/HX-Edit-Unbound-Manual-FR.pdf` with headless Chrome, printing separately if needed (FR-048).

**Checkpoint**: Size, coverage, method-shape, live-smoke and documentation evidence is complete.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Validate the installed product on both release targets, close the full gate, refresh the record and leave a clean diff.

- [x] T082 Build on macOS with `bash scripts/build-macos.sh`, inspect the installed `Resources/backend` tree for `sidecar/nam`, requirements, `lib/nam`, `lib/hx-unbound-floor` and absence of legacy `src`, then launch the installed app with isolated user data and confirm Workbench/Focus and worker startup; record results or display/hardware limitations in `specs/001-phase-6-completion/verification.md` (FR-033, FR-042, FR-052).
- [x] T083 On Windows build with `python scripts/build-windows.py`, inspect the NSIS-installed resources tree for the same slim package shape, then smoke-launch the installed app with isolated user data and confirm both pages and worker startup; record results or limitations in `specs/001-phase-6-completion/verification.md` (FR-030, FR-033, FR-052).
- [x] T084 Run the full gate: `npm run typecheck`, `npm run lint`, `npm run build`, `npm run test:unit`, `npm test`, `HX_UNBOUND_TS_DEMO_SMOKE=1 node --test test/electron-ts-demo.test.js`, `node --test test/electron-live.test.js`, `npm run test:coverage`, `npm run audit:shape` and the slim Python tests (`.venv/bin/python -m pytest sidecar/nam/tests -q`, or `.venv/Scripts/python.exe` on Windows); fix failures without weakening gates and record exact pass/fail/skip counts in `specs/001-phase-6-completion/verification.md` (FR-044-FR-047, FR-051).
- [x] T085 Refresh documented test counts in `AGENTS.md`, `README.md` and `docs/README.md` from T084, and mark the completed feature items in `docs/TODO.md`; remove stale "not yet wired" text and old totals (FR-049).
- [x] T086 Run the quickstart hardware checks for Levels, A/B Hear and Floor transfers when a Floor and PC audio output are available and run `HX_EDIT_RES=... .venv/bin/python -m pytest lib/legacy/tests/test_floor_capture_set_contract.py -q` against the pinned `lib/hx-unbound-floor/` when resources exist; record commands, outcomes, skipped display/hardware checks and every physical limitation in `specs/001-phase-6-completion/verification.md` (FR-052, SC-011, SC-012).
- [x] T087 Remove scratch files, `__pycache__`, `.pytest_cache` and generated temporary artifacts; review `git status` and the full diff against this feature, record the final clean-tree check in `specs/001-phase-6-completion/verification.md`, keep only intended changes, and create no commit unless explicitly requested (FR-050).

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies; T001 must land before coverage and `audit:shape` usage.
- **Foundational (Phase 2)**: Depends on Setup; blocks all user stories.
- **User Stories (Phases 3-7)**: All depend on Foundational completion. US1 is the MVP. US2 and US3 can be developed against fakes; their cross-story refinements depend on the Level store and Level job hooks listed below. US4 starts only after US1, US2 and US3 no longer use the legacy path. US5 starts after the feature behavior is stable and closes the quality debt.
- **Polish (Phase 8)**: Depends on all desired user stories and closes the release gates.

### User Story Dependencies

- **US1 (P1)**: Starts after Foundational; no dependency on later stories. Establishes `LevelGuitarStore` and the Level active-job/abort hooks.
- **US2 (P2)**: Starts after Foundational; T035 waits for T021 (shared guitar store), and its tools-recovery verification uses the live optimizer wiring. It is independently testable with fakes before that refactor.
- **US3 (P2)**: Starts after Foundational; T051 waits for T030 (Level active-job/abort hooks). The Floor tool and pack tests remain independent of US1/US2 fakes.
- **US4 (P2)**: Depends on US1, US2 and US3 because the oracle is removed only after the new behavior is settled. T054 fixture work depends on T002.
- **US5 (P3)**: Depends on US1-US4 for the final splits and coverage; T063-T073 can start only after the code they split is behavior-complete.

### Within Each User Story

- Tests are written first and must fail for the expected reason.
- Models/types and pure logic precede services; services precede wiring; wiring precedes the story checkpoint.
- Split/extract tasks move their tests and guard assertions with the code.
- A story checkpoint is validated independently before moving to the next priority when possible.

### Parallel Opportunities

- **Setup/Foundation**: T002, T003 and T010 are independent of the runtime work; T004, T006 and T011 can proceed while T005/T008/T009 wire the boundaries.
- **US1**: T012-T017 are separate test files; T019 and T020 are separate pure helper modules; T022 can run in parallel with T021/T024.
- **US2**: T031-T034 are separate test files; T035, T037 and T039 touch different files.
- **US3**: T040 creates the fake fixture; then T041-T044 can run in parallel. T046, T048 and T049 are separate modules after T045.
- **US5**: T063-T073 are eleven independent split groups over disjoint files. T075 and T080 can proceed alongside the split groups; T078 waits for the `Application.ts` split in T063.
- **Polish**: T082 and T083 are platform-specific; they may run on separate machines. T085/T086 depend on the outcomes of T084 and the platform smokes.

---

## Parallel Example: User Story 1

```text
Task: "T012 [P] [US1] Add Python contract tests in sidecar/nam/tests/test_level_audio.py ..."
Task: "T013 [P] [US1] Extend test/unit/nam-sidecar-client.test.ts ..."
Task: "T014 [P] [US1] Add test/unit/backend-live-levels.test.ts ..."
Task: "T015 [P] [US1] Add test/unit/level-guitar-store.test.ts ..."
Task: "T019 [P] [US1] Implement src/domain/backend/live/levels/analysis.ts ..."
Task: "T020 [P] [US1] Implement src/domain/backend/live/levels/plan.ts ..."
```

## Parallel Example: User Story 3

```text
Task: "T041 [P] [US3] Add test/unit/floor-tool-runner.test.ts ..."
Task: "T042 [P] [US3] Add test/unit/floor-packs.test.ts ..."
Task: "T043 [P] [US3] Add test/unit/live-worker-lease.test.ts ..."
```

## Parallel Example: User Story 5

```text
Task: "T063 [P] [US5] Split src/main/app/Application.ts and the main app/composition services ..."
Task: "T066 [P] [US5] Split the renderer inspector/chain/library services ..."
Task: "T072 [P] [US5] Split the session/live domain files ..."
Task: "T075 [P] [US5] Configure the V8 coverage provider ..."
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup.
2. Complete Phase 2: Foundational.
3. Complete Phase 3: User Story 1.
4. Stop and validate the Levels fake-session tests and the offline-demo withholding test.
5. Treat this as the MVP; A/B verification, Floor and runtime retirement add the remaining product scope.

### Incremental Delivery

1. Setup + Foundational -> worker isolation, locator and test seams ready.
2. US1 -> live Levels works and is testable independently.
3. US2 -> A/B Hear is trusted and documented as a live-only capability.
4. US3 -> Floor look/Art packs work while the app stays open.
5. US4 -> one supported runtime, no forced Python, no legacy package.
6. US5 -> size, coverage, method shape, smoke and docs are current.
7. Polish -> both packaged builds and the final verification record.

### Parallel Team Strategy

1. One developer owns the Python worker move and locator while another prepares fixtures and audit tooling.
2. After Foundation, US1 and US2 test work can run in parallel; US3 starts against the fake tool and joins through the Level job hooks.
3. After feature completion, assign disjoint US5 split groups in parallel, then run the final gate serially.
4. Packaging on macOS and Windows can run separately once the feature and docs are final.

---

## Notes

- Tests are not optional in this feature: FR-008, FR-009, FR-022, FR-029, FR-043, FR-046, FR-047 and FR-051 require automated, contract, smoke or coverage evidence.
- `[P]` marks different-file work with no unfinished dependency; it does not waive the phase or story dependency.
- Constrained fields use inline citations such as `LevelGuitar.id` and `FloorTransfer.state`; the canonical definitions remain in `data-model.md`.
- The two plan Constitution gaps remain out of scope for this task list: no Pydantic-generated sidecar schema chain and no `ruff`/`pyright`/`mypy` gate are introduced. Do not claim either gap is closed.
- The ESLint `max-lines` setting stays at 600; the 350/250 physical-line audit is the SPEC evidence.
- Tests must use temporary isolated data and must never read or write real player data, recordings, caches or Floor records.
- Python oracle source may remain under `lib/legacy/src/` as an unshipped developer reference, but no standard runtime, build, package or test path may invoke it.
- No commit is created unless the user explicitly requests one.
