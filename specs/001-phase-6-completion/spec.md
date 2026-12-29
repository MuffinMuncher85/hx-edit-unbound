# Feature Specification: Phase 6 Completion and Runtime Retirement

**Feature Branch**: `001-phase-6-completion`

**Created**: 2026-12-28

**Status**: Draft

**Input**: User description: "Read docs/TODO.md and inspect the existing codebase to identify all remaining
unfinished tasks. Create a complete functional specification covering only the remaining items in TODO.md and
SPEC.md."

This feature is a runtime-boundary and release-scope change. Naming the application, the ML/audio worker, the
observed Floor, the bundled Floor tool and the required verification gates is part of the requirement; internal
modules, class names, wire APIs and file layouts are intentionally left to planning.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Complete live Levels on the Floor (Priority: P1)

A player with a connected Helix Floor wants to scan the output levels of chosen presets and snapshots using their
own guitar recording or the NAM input, review those measurements, apply trims, and undo the most recent apply. Until
the player chooses Apply, the scan must leave the unit's routing, preset, snapshot, edit buffer and undo history as
they were.

**Why this priority**: Levels exists only in the retired Python workflow. It is the largest missing live feature and
blocks the claim that the default TypeScript session has reached Phase 6 feature parity.

**Independent Test**: Run the live session against an emulated Floor session, a fake speaker-level meter and a fake
measurement worker. Complete a scan, adjust a trim, apply, undo, cancel and failure-restoration flows without
physical hardware or audio output.

**Acceptance Scenarios**:

1. **Given** a live Floor session with several snapshots and a saved guitar recording, **When** the player scans
   selected presets and snapshots, **Then** the page receives one result row per measured snapshot with loudness,
   peak, current output Level and progress, and the original routing, preset, snapshot, edit buffer and history are
   restored without saving the preset.
2. **Given** scan results, **When** the player applies trims to one preset, **Then** only its chosen output-Level
   snapshot values change, the edit buffer remains unsaved, and the page reports that the change is not saved.
3. **Given** an apply spanning more than one preset, **When** the player applies trims, **Then** each changed preset
   is saved, any refused save is reported as a failure, and the page does not claim success for a refused save.
4. **Given** the most recent successful apply, **When** the player selects Undo Last, including after restarting the
   app, **Then** the previous output-Level values and controller state are restored and the undo record is cleared.
5. **Given** an active scan, apply, undo or guitar recording, **When** the player cancels or closes the session,
   **Then** work stops cooperatively, temporary routing is restored, no partial result is presented as complete, and
   the page remains responsive.

### User Story 2 - Trust A/B Hear in the live session (Priority: P2)

A player with an optimized NAM version wants to hear the original version followed by the optimized version,
loudness-matched, on the PC's speakers or headphones. They need to know which guitar signal is being used, see
progress, stop playback, and be protected from accidentally listening through the Floor.

**Why this priority**: A/B Hear code has landed, but it has no dedicated regression or integration coverage. Without
verification it cannot be treated as complete, and it must not become an excuse to keep the Python workflow alive.

**Independent Test**: Use a fake sidecar renderer and fake playback player. Verify source choice, render-pair reuse,
playback order, output refusal, missing-tools recovery, cancellation and close cleanup without hardware.

**Acceptance Scenarios**:

1. **Given** a capture and optimized version with a saved guitar recording, **When** the player selects Hear,
   **Then** the page shows the selected source and progress, prepares a matched pair, and plays the original before
   the optimized version on PC output.
2. **Given** unchanged source, capture and version inputs and a reusable pair, **When** the player hears again,
   **Then** the existing pair is reused rather than rendered again.
3. **Given** no saved guitar recording and no NAM input, **When** the player selects Hear, **Then** the page explains
   how to create a usable source and does not start a render.
4. **Given** training tools are missing, **When** the player selects Hear, **Then** the existing tools-download flow is
   offered and a retry after installation can continue the request.
5. **Given** the system playback output is identifiable as the Floor, **When** the player selects Hear, **Then**
   playback is refused with instructions to choose PC speakers or headphones and no audio is sent to the Floor.
6. **Given** an active render or playback, **When** the player stops it or closes the session, **Then** work is
   cancelled, playback stops, temporary outputs are removed, and status returns to not listening.

### User Story 3 - Use Floor look and Art packs from the live session (Priority: P2)

A player using an HX Unbound Floor unit wants to choose and save the Floor look, manage Art packs, see whether the
required Floor tooling is ready, and send or apply content from the default live session.

**Why this priority**: Floor look and Art packs are the other major live capability still answered by unavailable
notices. They can be developed and verified independently with a fake Floor tool process.

**Independent Test**: Drive the live session against an isolated fake Floor tool process and local settings. Verify
look selection and persistence, readiness diagnostics, pack download/cancel/dismiss, send/apply outcomes, failure
messages and close cleanup without a physical unit.

**Acceptance Scenarios**:

1. **Given** a live session, **When** the page asks for Floor look or Art pack state, **Then** it receives current
   state and page messages at boot and after changes instead of an unavailable notice.
2. **Given** the player selects a look choice, **When** the app is relaunched, **Then** the choice is still present
   and reflects the saved local setting.
3. **Given** the bundled Floor tool, firmware developer file or unit is unavailable, **When** the player checks
   readiness or tries to send, **Then** the page names what is missing and does not claim that content was sent.
4. **Given** available Art packs, **When** the player downloads, cancels or dismisses a pack, **Then** progress and
   final state reflect the real outcome and incomplete packs are never presented as ready.
5. **Given** ready tooling, **When** the player saves the look or sends/applies content, **Then** the bundled Floor
   tool performs the transfer while the app reports success, refusal or failure accurately.
6. **Given** a download or transfer in progress, **When** the player cancels or closes the app, **Then** temporary
   work is stopped or cleaned up and no later completion message contradicts the cancelled state.

### User Story 4 - Give players one runtime and one supported feature set (Priority: P2)

A player and a release engineer need every documented feature to work in the default application without selecting a
legacy Python mode. The packaged application must contain the TypeScript application, a slim ML/audio worker, its
converter, training requirements and any required Floor tools, but no legacy Python session or HTTP backend.

**Why this priority**: A forced legacy path and a wholesale legacy package would preserve two inconsistent products
and keep the incomplete Phase 6 state alive even after the live features land.

**Independent Test**: Start the default demo and live paths with no override in an environment where legacy Python
support is absent. Inspect a packaged build and verify its runtime paths, contents and standard behavior.

**Acceptance Scenarios**:

1. **Given** the default application, **When** it starts with no Floor, **Then** it runs the TypeScript demo and no
   legacy session or HTTP server process is started.
2. **Given** a supported Floor, **When** the default application starts, **Then** the TypeScript live session owns the
   session and the only Python process permitted is the ML/audio worker.
3. **Given** previously documented legacy-selection settings, **When** the app starts, **Then** no setting can select
   a Python session/HTTP backend or reintroduce a second behavior mode.
4. **Given** a packaged build, **When** its installed resources are inspected and launched, **Then** it contains no
   legacy session, demo, HTTP or catalog modules and every documented live feature runs from the shipped layout.
5. **Given** a normal test run, **When** the automated suite executes, **Then** it passes without requiring the
   legacy Python backend; explicitly requested parity checks may use a developer-only reference and must skip when it
   is absent.

### User Story 5 - Trust the verification record and documentation (Priority: P3)

A maintainer needs the remaining oversized files, short-method and nesting rules, coverage targets, smoke coverage
and documentation to describe the actual product. They also need the final manual and release state to be reproducible
after Phase 6.

**Why this priority**: These are completion-quality requirements. They prevent the finished feature set from
regressing into the same Phase 6 debt and prevent players from being told about a runtime that no longer exists.

**Independent Test**: Run the quality audits and full verification suite, then inspect both manuals and generated
PDFs against the final runtime and feature behavior.

**Acceptance Scenarios**:

1. **Given** the final source tree, **When** the size and structure audits run, **Then** the remaining over-limit
   application files have been split and the documented method and nesting limits are met in the changed areas.
2. **Given** the workbench domain and extracted renderer services, **When** coverage is generated, **Then** the
   100% target is measured and every exception is written down with a reason.
3. **Given** a built app with no physical Floor, **When** the expanded Electron smoke runs, **Then** both pages load
   without console errors and the mock-USB/live path is exercised.
4. **Given** the final documentation, **When** the English and French manuals and repository docs are checked,
   **Then** they describe A/B Hear, Levels, Floor look/Art packs and one runtime, contain no forced-legacy
   instructions, and both PDFs have been regenerated.
5. **Given** the full gate, **When** all checks finish, **Then** TypeScript, lint, build, unit, Node, opt-in Electron
   smoke and Python verification pass, and any residual hardware limitation is explicitly recorded rather than
   implied to have been tested.

### Edge Cases

- The Floor is connected but HX Edit holds the USB interface; live selection falls back to the demo while a later
  retry can use the unit.
- A Levels scan finds a preset with no final output, no active input, a lane B with its own output, or an output
  Level controlled by something other than Snapshots.
- A scan or apply is cancelled while a preset, snapshot or routing change is in flight; the original edit buffer and
  undo history must be restored after a failure.
- A preset is changed outside the app during Levels apply, a different setlist is loaded, or the Floor disconnects.
- The saved guitar recording is removed, missing or unreadable; no NAM input exists; the user records a second take
  with the same name.
- A cached A/B render is stale, partial or unreadable; training tools are removed after a successful render; the PC
  output changes to the Floor between attempts.
- A Floor tool, developer file, pack download or send fails midway; the unit is disconnected; the app closes during
  download or transfer.
- Legacy Python is absent while running the standard suite; a developer explicitly requests a parity comparison.
- An old backend-selection setting remains in the environment or configuration after upgrading.
- Hardware validation is unavailable on a given OS, while the automated fallback tests still need to prove behavior.
- A manual generation environment cannot print both manuals together and must print one separately.

## Requirements _(mandatory)_

### Functional Requirements

#### A/B Hear

- **FR-001**: The live session MUST make Hear available for a library capture/version that has both deliverable
  audio files and MUST play the optimized version against its matching original.
- **FR-002**: Hear MUST use the most recent saved guitar recording as its source when one is usable, otherwise the NAM
  input file, and MUST name the chosen source; when neither is usable it MUST explain how to create one.
- **FR-003**: Hear MUST prepare a loudness-matched original/optimized pair, reuse a compatible cached pair and
  regenerate whenever a source, capture, version or relevant setting changes or an existing pair is unusable.
- **FR-004**: Hear MUST play the original first and the optimized version second on PC output only. When the system
  output can be identified as the Floor, it MUST refuse with instructions to use PC speakers or headphones.
- **FR-005**: Hear MUST expose listening state, source, progress, completion and errors; Stop MUST cancel rendering
  and playback; session close MUST stop playback, cancel work and remove partial temporary artifacts.
- **FR-006**: When training tools are missing, Hear MUST identify the requirement, offer the existing training-tools
  download flow and allow the pending Hear request to continue after installation without starting a second one.
- **FR-007**: The offline demo MUST NOT present a working Hear action or a legacy-mode fallback. Its permanent
  inability to provide A/B Hear MUST be documented.
- **FR-008**: Automated unit coverage MUST include source selection, render cache key and reuse, matched render pair,
  cancellation, player command selection and refusal to play on a Floor output.
- **FR-009**: Automated live-session coverage MUST use a stub renderer/player to exercise Hear start and stop,
  listening status, progress and notices, missing-training-tools recovery, errors and close cleanup.

#### Levels

- **FR-010**: The live session MUST make a full Levels workflow available, including scan, apply, undo, record guitar,
  remove guitar and cancel. None of these actions may return an unavailable notice in a supported live session.
- **FR-011**: Scan MUST let the player choose presets and snapshots (all or a selected subset), and use a chosen
  recorded guitar or the NAM input as the test signal.
- **FR-012**: Scan MUST temporarily route the signal through the supported USB input pair (USB 7/8) and output pair
  (USB 1/2), measure each selected snapshot's loudness, peak and current output Level, and report progress per
  snapshot.
- **FR-013**: Scan MUST restore routing, the player's original preset, snapshot, edit buffer and undo/redo history
  after success, cancellation and failure; a scan MUST NOT save changes to the Floor.
- **FR-014**: Levels MUST refuse structurally unsafe or unmeasurable presets, including no final output, no active
  input, an output restricted to an unsupported lane B path, or an output Level controlled by an unsupported
  controller, with an actionable explanation and no destructive change.
- **FR-015**: Scan results MUST show preset, setlist, snapshot, snapshot name, loudness, peak, current Level and any
  skipped measurement note, and MUST let the player adjust trims within the supported output-Level range.
- **FR-016**: Apply MUST change only the chosen outputs and snapshots, making output Level snapshot-controlled only
  when needed and clamping or rejecting unsupported trims. A single-preset apply MUST leave the live edit buffer
  unsaved; a multi-preset apply MUST save each changed preset and report any refusal. It MUST NOT report success if a
  save was refused.
- **FR-017**: Undo Last MUST restore the previous output-Level values, snapshot assignments and controller state for
  the most recent apply, including after an app restart while that record is current, then clear the record. It MUST
  report when there is nothing to undo or a restore is refused.
- **FR-018**: The player MUST be able to record a short named guitar take after a countdown, retain multiple takes,
  choose the active recording, remove a recording and persist the set locally. A missing file or unusable audio
  input MUST produce an actionable error.
- **FR-019**: Levels MUST expose busy state, progress, success/error messages and retained preferences; only one
  Level operation may run at a time. Cancel and session close MUST stop active work and clean up temporary routing
  and artifacts.
- **FR-020**: Loudness measurement and audio capture/playback required by Levels MUST remain in the slim ML/audio
  worker; session state, USB editing, routing, undo records and saved guitar persistence MUST remain in the
  application's native runtime.
- **FR-021**: The offline demo MUST continue to withhold Levels, state that the workflow needs a Floor, and never
  redirect the player to a hidden legacy backend.
- **FR-022**: Automated coverage MUST use a fake meter/measurement worker and fake USB session to verify scan routing,
  snapshot trims, apply, undo, cancel, busy behavior and restoration after failure.

#### Floor look and Art packs

- **FR-023**: The live session MUST serve Floor look state and the Floor look and Save for the Floor actions instead
  of unavailable notices, and MUST send current Floor messages at boot and after each relevant change.
- **FR-024**: Floor look choices MUST be stored locally, survive an app relaunch and be reported consistently after
  settings reload, unit disconnect or a failed send.
- **FR-025**: Art pack state MUST identify required tooling, firmware developer input and unit readiness, and MUST
  name every missing prerequisite without claiming readiness when any is absent.
- **FR-026**: The player MUST be able to list Art packs, see pack state, download, cancel and dismiss downloads, and
  receive progress and final outcomes. Incomplete, unverified or cancelled downloads MUST NOT be shown as ready.
- **FR-027**: Save for the Floor, send and apply MUST hand actual Floor transfer to the pinned bundled Floor tool.
  The application MUST own state, persistence, readiness, orchestration, progress and messages around that transfer.
- **FR-028**: If the bundled Floor tool or required tool data is unavailable, send/apply MUST fail with an
  explanation and no false success. Cancellation and app close MUST stop the in-flight operation and leave no
  misleading later completion.
- **FR-029**: Automated tests MUST use a fake Floor tool process to cover readiness, pack state, send/plan success and
  failure, cancellation, settings persistence and close cleanup. Existing contract tests for the real tool MUST
  show whether a sent payload is valid.
- **FR-030**: The packaged build MUST continue to stage the bundled Floor tool and its license data, and readiness
  MUST prove the tool can be found from the packaged layout.

#### One runtime and Python retirement

- **FR-031**: The default application MUST have no forced Python selection, no Python session/HTTP backend spawn, no
  backend URL mode, no legacy session HTTP fallback and no route that exists only to proxy to a Python session.
- **FR-032**: No environment setting, startup flag or persisted option may select a Python session or HTTP backend.
  The demo and live sessions are the only supported session modes.
- **FR-033**: The shipped application and packaged resources MUST contain no legacy Python session, demo, live, HTTP
  server or catalog implementation. They MUST contain only the TypeScript application, the slim ML/audio worker,
  its required modules, the converter, training requirements and still-required Floor tools.
- **FR-034**: Oracle-only Python MAY remain in the repository only as an unshipped developer reference for producing
  parity fixtures. No product startup path, standard test, build or package may require it; explicitly requested
  parity comparisons MUST skip when it is absent.
- **FR-035**: Python-oracle-dependent tests and probes MUST be replaced by TypeScript behavior tests, golden fixtures
  or checks against the slim worker. Source-text guards MUST be replaced by behavior-level assertions wherever the
  behavior can be exercised; useful parity fixtures MUST be retained.
- **FR-036**: The build and packaging documentation MUST describe a bundle with no legacy source tree and MUST
  describe how the slim worker, converter, training requirements and Floor tools are located in development and
  packaged layouts.
- **FR-037**: The Python Floor window/launcher path MUST be retired and the Linux test exclusion that exists only
  for its unavailable window dependency MUST be removed from the standard Python test command.
- **FR-038**: Repository docs and both manuals MUST remove all instructions, environment examples, architecture
  claims and limitations that describe a forced Python backend or a shipped Python session/HTTP runtime.

#### Slim ML/audio worker

- **FR-039**: The worker MUST remain limited to NAM conversion, loudness measurement, audio I/O required by those
  operations, optimization/training, A/B rendering, training-tools management and the model helpers those jobs
  require. It MUST NOT own UI state, general business logic, HTTP serving, USB editing, session state, catalog
  parsing or preset management.
- **FR-040**: The worker MUST be self-contained under its own packaged directory for the modules it uses and MUST
  start when the legacy Python source tree is absent. It MUST NOT add that tree to its import path.
- **FR-041**: Development and packaged layouts MUST preserve the converter location, training requirement pins, and
  sidecar-relative lookup rules. The application's single Main-process locator MUST choose the sidecar interpreter
  in development and packaged builds without relying on a global PATH Python, while training jobs MAY use the
  separately managed training-tools interpreter.
- **FR-042**: The bundler MUST copy only the worker directory, required NAM modules and helpers, converter, training
  requirements and still-required Floor tool assets; it MUST NOT copy all legacy Python application modules.
- **FR-043**: Worker tests MUST prove startup and protocol behavior without the legacy tree, continue to cover
  conversion, measurement, optimization, rendering, cancellation and training-tools behavior, and assert the
  shipped bundle layout. The worker documentation MUST describe the slim layout.

#### Quality, verification and documentation

- **FR-044**: All first-party application source files outside the retired legacy renderer MUST meet the SPEC's
  350-line hard ceiling. Phase 2 and Phase 4 service files MUST meet the tighter 250-line target.
- **FR-045**: Files touched by this remaining work MUST be audited for the SPEC's method limit of 35 lines and
  nesting limit of 2; any remaining exception MUST be recorded with its reason rather than hidden behind lint.
- **FR-046**: Coverage reporting MUST be added for the workbench domain and the extracted renderer services and MUST
  verify the SPEC's 100% target or record each exception with a reason. Missing behavior tests MUST be added where
  source-text guards currently substitute for them.
- **FR-047**: Electron smoke coverage MUST extend beyond the TypeScript demo to exercise a mock-USB/live path
  without requiring physical hardware, checking both Workbench and Focus pages for boot without console errors.
- **FR-048**: `AGENTS.md`, `README.md`, `docs/FRONTEND.md`, `docs/CHANGES.md`, `docs/FLOOR-WORKFLOW.md`,
  `docs/README.md`, related platform docs and both EN/FR manuals MUST describe the final A/B, Levels, Floor
  look/Art-pack behavior and the one-runtime architecture. Both manual PDFs MUST be regenerated.
- **FR-049**: Documentation test counts MUST be refreshed from the final verified suite, and stale counts or
  "not yet wired" statements MUST not remain.
- **FR-050**: Before completion, scratch files, Python caches and pytest caches MUST be removed; the final diff MUST
  contain only intended changes, and no commit is created unless explicitly requested.
- **FR-051**: The full verification gate MUST pass: TypeScript compilation, JS/TS linting, build, Vitest, Node tests,
  the opt-in TypeScript-demo Electron smoke when resources and display are available, and Python pytest. No required
  test may depend on the retired Python session backend.
- **FR-052**: Because this feature changes packaging and the worker entry point, a packaged build on each supported
  OS MUST be smoke-launched from its installed layout and must start the Workbench/Focus pages and the ML/audio
  worker. Hardware-only validation remains required when suitable hardware is available and MUST be recorded as an
  explicit limitation when it is not.

### Key Entities

- **Level scan row**: Preset, setlist, snapshot number and name, measured loudness and peak, current output Level,
  adjusted trim, applied amount and skip/error note.
- **Guitar recording**: Stable identity, display name, measured peak, recording time, local take file and active
  selection.
- **Level undo record**: Applied preset set, affected outputs, original per-snapshot Level values, whether snapshot
  control was newly assigned, save flag and timestamp.
- **A/B render pair**: Source identity, capture identity, optimized version identity, cache key, original and
  optimized audio references, matching metadata and usability state.
- **Floor look/Art pack state**: Look choice, persisted local settings, readiness result, pack inventory, download
  progress and send/apply status.
- **Runtime manifest**: Supported session modes, launchable worker assets, packaged converter/tool paths and the
  absence or presence of legacy Python session components.
- **Verification record**: Commands, outcomes, coverage summary, size/method audit, smoke results and any hardware
  validation limitation.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: All six Levels actions complete through the live session with zero "not available" responses: 100% of
  the documented scan, apply, undo, record, remove and cancel scenarios pass.
- **SC-002**: In 100% of cancellation and failure tests, Levels restores routing, preset, snapshot, edit buffer and
  undo history; apply refuses to claim success when any required save is refused.
- **SC-003**: A/B Hear passes its source-selection, cache-reuse, playback-order, missing-tools, cancellation and
  cleanup tests, with zero tests that play or send audio to a Floor output.
- **SC-004**: Every Floor look and Art-pack request receives state or an actionable result, with zero unavailable
  notices. Readiness identifies the missing prerequisite in 100% of tested partial-tooling cases.
- **SC-005**: Default startup creates zero Python session or HTTP processes and offers zero paths that select a
  legacy backend. A packaged build contains zero legacy session/demo/live/HTTP/catalog modules.
- **SC-006**: The ML/audio worker starts successfully with the legacy Python tree absent, and 100% of runnable
  worker contract, conversion, measurement, optimization, rendering, cancellation and packaging-layout tests pass;
  environment-dependent skips are explicitly listed.
- **SC-007**: 100% of first-party application source files meet the 350-line ceiling, and all Phase 2/4 service files
  meet the 250-line target; method and nesting audits are completed, with any exception explicitly recorded.
- **SC-008**: A coverage report is generated for the workbench domain and extracted renderer services. Every target
  area either reaches 100% or has each uncovered case recorded with a reason.
- **SC-009**: The expanded Electron smoke exercises the mock live path and both pages complete boot with zero console
  errors.
- **SC-010**: Repository docs and both manuals contain no forced-legacy instructions or "not yet wired" claims for
  A/B, Levels, Floor look/Art packs or the retired runtime; both manual PDFs are regenerated and test counts match
  the final suite.
- **SC-011**: The complete TypeScript, Node, Electron-smoke and Python verification gates finish with zero failures;
  any skipped hardware/display-dependent case is explicitly listed, and packaged smoke succeeds on each supported OS.
- **SC-012**: A player can complete Levels, A/B Hear and Floor look/Art-pack workflows from a packaged install
  without environment variables, a developer command, or a legacy backend switch.

## Assumptions

- Scope is limited to the remaining Phase 6 and quality items in `docs/TODO.md` and the outstanding requirements in
  `docs/SPEC.md`. Completed Phases 0–5, already landed Phase 6 behavior and unrelated feature redesigns are not
  reopened.
- The offline demo remains hardware-free and audio-training-free. A/B Hear is not ported to the demo; its absence is
  a documented permanent demo limitation. Levels remains live-only.
- The pinned bundled Floor tool remains responsible for actual Floor transfers. The application ports the
  surrounding look state, persistence, readiness, pack management, orchestration and page messages.
- Oracle-only Python may remain as a developer reference, but it is not a supported runtime. It may not be required
  by standard tests, builds, packages or player-facing behavior. This is the explicit retirement decision.
- The SPEC's 350-line hard ceiling remains the completion target even if the configured lint warning threshold is
  temporarily looser. The lint threshold is a remediation aid, not proof of compliance.
- Training tools remain optional downloads and are not bundled; their absence is an expected user state, not a
  release failure.
- Automated substitutes are mandatory when physical hardware is unavailable. Real Floor, audio-output and unit
  validation are performed whenever suitable hardware is available and are recorded as explicit limitations
  otherwise.
- Packaging verification covers the supported macOS and Windows products. Full release publication and version
  numbering remain outside this feature.
- Existing user preferences, guitar recordings, undo records, render cache and Floor handoff data are preserved or
  migrated without reading or writing real user data during tests.
