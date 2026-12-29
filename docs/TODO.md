# TODO — Remaining `SPEC.md` work

Checked: 2026-12-28.

**Status:** Phases 0–5 and the Phase 6 feature work are in the default TypeScript runtime: Levels, A/B Hear and Floor
look/Art packs are wired into the live session, the Python session/HTTP backend and forced-Python host are retired
from the app, build and standard tests, and the NAM sidecar is self-contained. The quality pass (splits, coverage,
shape audit and the final gate) is complete on this host; hardware-dependent checks still need a real Floor. See
`specs/001-phase-6-completion/verification.md`.

Verification at the time of this check:

- `npm run typecheck` — pass
- `npm run lint` — pass
- `npm run build` — pass
- `npm run test:unit` — 81 files, 629 tests passed
- `npm test` — 71 tests: 68 pass, 3 skipped at this checkout
- Electron smoke tests (`test/electron.test.js`, `test/electron-live.test.js`) — skipped at this checkout without HX Edit resources
- `.venv/bin/python -m pytest -q` — 35 passed (the slim sidecar suite)

## 1. Phase 6 feature parity

### 1.1 A/B Hear (live) — complete

The TS files `LiveListenService.ts`, `LiveListenSource.ts` and `LiveListenPlayer.ts` are wired through
`LiveOptimizeService` and `LiveSlotActions`, with Vitest and live-wiring coverage.

- [x] Add unit tests for `LiveListenService`, `LiveListenSource` and `LiveListenPlayer`: source selection (saved
      guitar, then NAM input), cache key and render reuse, matched render pair, cancellation, player command selection,
      and the refusal to play on a Floor output.
- [x] Verify the live session integration end to end with a stub sidecar/player: `listen` and `listenStop` route,
      `listening` status fields, progress/notification messages, error and missing-training-tools paths, and close
      cleanup. Update tests if the wiring is incomplete.
- [x] Decide whether the TS demo must expose A/B Hear. It is a documented permanent demo limitation; the demo withholds
      it with an honest notice.
- [ ] Validate on a real Floor and audio output on each supported OS if hardware is available.
- [x] Update the docs to describe the live A/B Hear behaviour and the demo limitation.

### 1.2 Levels (live) — complete

`LiveLevelsService`, `LevelsRuntime` and the `LiveSlotActions` routing implement scan, apply, undo, guitar recording,
removal and cancel in TypeScript. Loudness measurement and audio I/O stay in the sidecar; routing, undo records and
saved guitar persistence are in the application.

- [x] Implement the per-preset/per-snapshot scan, measuring route
      (USB 7/8 input, USB 1/2 output), output Level snapshot reads/writes, restore of routing and snapshot, apply,
      undo records, saved guitar recordings, and cancel.
- [x] Add any missing measurement/signal-generation RPCs to the NAM sidecar (keep loudness measurement and audio I/O
      in Python; keep session, USB editing, routing and record persistence in TypeScript).
- [x] Wire the six level actions through `LiveSlotActions` / `LiveSlotService`,
      including `levels` prefs, status, progress messages, blocking/busy state and close cleanup.
- [x] Add tests with a fake meter/sidecar and fake USB session for scan routing, snapshot trims, apply, undo,
      cancel and failure restoration.
- [x] Keep the offline demo honest (no audio/Floor); its notices and tests cover the refusal.
- [x] Update docs and the manual to describe the live-only Levels workflow.

### 1.3 Floor look / Art packs — complete

`LiveFloorService` and its store/download/readiness/transfer modules serve the Floor look and Art-pack state in the
default live session. Save/Send/Apply/Check run the pinned `hx-unbound-floor` tool
(`helix-floor/floor/auto/floor_look.py`) under a hardware lease while the app stays open.

- [x] Implement a TypeScript `LiveFloorService` (and the `ports.floor` adapter) covering the Floor look state,
      look save, local settings/look persistence, Art pack listing, download/cancel/dismiss, readiness checks and the
      page messages currently produced by `live_floor.py` / `floor_send.py`.
- [x] Keep the submodule's `floor_look.py` for the actual Floor transfer, wire `floor` and `lookSave` in the live
      session, and emit the `floor` messages at boot and after changes. There is no separate send window.
- [x] Add tests with a fake Floor tool process for readiness, pack state, send/plan success and failure, cancel,
      settings persistence and close cleanup. Keep the contract tests for the real tool where present.
- [x] Keep the packaging staging of `lib/hx-unbound-floor`.
- [ ] Validate against an HX Unbound Floor unit and developer `.live.json` if hardware is available.
- [x] Update docs and the manual.

## 2. Retire the Python session backend (Phase 6F) — complete

The default app has no forced-Python mode and no Python session/HTTP backend. `lib/legacy/src` remains only as an
unshipped developer reference.

- [x] Remove the forced-Python mode selection, the Python backend spawn path (`BackendProcessManager`,
      `BackendBootstrap`, backend URL state, the `SessionIpcController` HTTP fallback and the oracle-only `/api/*`
      proxy), and the legacy send-window/relaunch handover.
- [x] Retire the Python session/demo/live/HTTP modules from the runtime and package. Keep the source tree as an
      unshipped developer reference for parity and the opt-in Floor contract test; it never ships.
- [x] Replace Python-oracle tests and probes with TypeScript behavior tests or golden fixtures. Keep the parity
      fixtures that still prove TS output matches the old implementation.
- [x] Stop `scripts/bundle-backend.py` from copying `lib/legacy/src`; ship only the slim NAM sidecar, its modules,
      `lib/nam`, requirements and the pinned Floor tool.
- [x] Update `AGENTS.md`, `README.md`, `docs/*` and the EN/FR manuals to remove the forced-oracle instructions and the
      claim that the Python backend is a runtime path.
- [x] Remove the Linux `test_floor_send_window.py` exclusion with the retired window/launcher code.

## 3. Slim the NAM sidecar (Phase 6D) — complete

`sidecar/nam/server.py` owns its dependency closure beside itself: `nam_convert`, `nam_level_measure`, `nam_light`,
`nam_optimize`, `nam_ab_render`, `nam_tools` and `nam_inventory`. It does not put `lib/legacy/src` on `sys.path`.

- [x] Move the sidecar-required NAM modules under `sidecar/nam/` and remove the dependency on `lib/legacy/src` from
      `server.py`.
- [x] Keep the converter in `lib/nam/`, the training pins, and the checkout/packaged path rules working; update
      `PathResolver`, `paths.ts`, `scripts/bundle-backend.py` and the sidecar README for the new layout.
- [x] Re-run the NAM sidecar client/converter/measure/render tests and add a test that the sidecar can start without
      the legacy Python tree present.
- [x] Update `sidecar/nam/README.md` for the slim layout.

## 4. Quality, tests and documentation

- [x] Bring remaining files under the SPEC size targets: no file > 350 lines (hard ceiling), and Phase 2/4 service
      files should be ≤ 250. Currently several physical line counts exceed those targets (for example
      `src/main/services/LibraryRepository.ts`, `src/main/app/Application.ts`,
      `src/renderer/workbench/services/LevelsService.ts`, `LayoutViewService.ts`, `FloorLookService.ts`,
      `src/domain/backend/tone3000/session.ts`). Lint currently enforces only a 350-line warning with comments/blanks
      skipped, so audit and split these against the stricter SPEC rule.
- [x] Audit method lengths (≤ 35 lines) and nesting depth (≤ 2) in the files touched by the remaining work; lint
      clean is not a substitute for the SPEC review.
- [x] Add test coverage reporting and verify the SPEC target for `src/domain/workbench/**` and the Phase 4 services
      (100%), or record and justify any exception. Add missing behavior tests rather than source-text guards where
      possible.
- [x] Extend Electron smoke coverage beyond the TS demo (at least the mock-USB/live path if it can run without
      hardware) and check both Workbench and Focus pages after renderer changes.
- [x] Update `AGENTS.md`, `README.md`, `docs/FRONTEND.md`, `docs/CHANGES.md`, `docs/FLOOR-WORKFLOW.md`,
      `docs/README.md` and the EN/FR manuals for A/B, Levels, Floor look/Art packs and the oracle retirement; regenerate
      both manuals' PDFs, printing the French manual separately if a combined Electron print fails.
- [x] Keep test counts in docs current after each change. Current baseline: 629 Vitest tests, 68 passing / 3 skipped
      Node tests and 35 passing sidecar pytest tests.
- [x] Before finishing: remove scratch files, `__pycache__` and `.pytest_cache`, review the complete uncommitted diff,
      and leave no commit unless explicitly requested.

## 5. Completion definition

- [x] All Phase 6.1 matrix modules are either pure TypeScript or in the slim PyTorch/audio sidecar; the default app
      has no Python HTTP/session process and no forced-oracle path.
- [x] Levels, A/B Hear and Floor look/Art packs work in the live TypeScript session (or have a documented, tested
      decision that they cannot).
- [x] `npm run typecheck`, `npm run lint`, `npm run build`, `npm run test:unit`, `npm test` and pytest pass on this checkout.
      The Electron smokes skip here without HX Edit resources; the opt-in demo smoke was not run on this host.
- [x] Docs and manuals match the final runtime/package layout and feature set.

Mark this file complete only when every `SPEC.md` acceptance criterion above is satisfied.
