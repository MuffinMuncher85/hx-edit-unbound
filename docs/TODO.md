# TODO — Remaining `SPEC.md` work

Checked: 2026-12-28.

**Status:** Phases 0–5 are complete. Phase 6 is only partly complete: the default demo and live sessions run in
TypeScript, but Levels and Floor look/Art packs are still unwired, the Python oracle still has a forced runtime path
and ships wholesale, and the NAM sidecar still imports the full legacy Python source tree. A/B Hear landed in code but
has no regression tests yet.

Verification at the time of this check:

- `npm run typecheck` — pass
- `npm run lint` — pass
- `npm run build` — pass
- `npm run test:unit` — 44 files, 342 tests passed
- `HX_EDIT_RES=... npm test` — 80 tests: 78 pass, 2 skipped
- `HX_EDIT_RES=... HX_UNBOUND_TS_DEMO_SMOKE=1 node --test test/electron-ts-demo.test.js` — pass
- `HX_EDIT_RES=... .venv/bin/python -m pytest -q --tb=short --ignore=lib/legacy/tests/test_floor_send_window.py` —
  536 passed, 17 skipped, 50 subtests passed

## 1. Phase 6 feature parity

### 1.1 A/B Hear (live) — implementation landed, verification outstanding

The TS files `LiveListenService.ts`, `LiveListenSource.ts` and `LiveListenPlayer.ts` exist, are constructed by
`LiveOptimizeService`, and `listen` / `listenStop` are routed through `LiveSlotActions`. There are no Vitest tests
covering them.

- [ ] Add unit tests for `LiveListenService`, `LiveListenSource` and `LiveListenPlayer`: source selection (saved
      guitar, then NAM input), cache key and render reuse, matched render pair, cancellation, player command selection,
      and the refusal to play on a Floor output.
- [ ] Verify the live session integration end to end with a stub sidecar/player: `listen` and `listenStop` route,
      `listening` status fields, progress/notification messages, error and missing-training-tools paths, and close
      cleanup. Update tests if the wiring is incomplete.
- [ ] Decide whether the TS demo must expose A/B Hear. The Python demo library supported it, while the TS demo does
      not; either port it to the demo host or document it as a permanent demo limitation before the Python oracle is
      retired.
- [ ] Validate on a real Floor and audio output on each supported OS if hardware is available.
- [ ] Update the docs that still list A/B Hear as unwired.

### 1.2 Levels (live) — not implemented in TypeScript

`LiveSlotActions` still returns `Levels is not available in this live session yet.` for `levelScan`, `levelApply`,
`levelUndo`, `levelGuitar`, `levelGuitarRemove` and `levelCancel`. The sidecar already exposes loudness `measure`; the
scan/apply orchestration is still Python (`live_levels.py`, with helpers in `nam_level.py` and `nam_level_flow.py`).

- [ ] Port the `live_levels.py` orchestration to TypeScript: per-preset/per-snapshot scan, measuring route
      (USB 7/8 input, USB 1/2 output), output Level snapshot reads/writes, restore of routing and snapshot, apply,
      undo records, saved guitar recordings, and cancel.
- [ ] Add any missing measurement/signal-generation RPCs to the NAM sidecar (keep loudness measurement and audio I/O
      in Python; keep session, USB editing, routing and record persistence in TypeScript).
- [ ] Wire the six level actions through `LiveSlotActions` / `LiveSlotService` instead of the unavailable notices,
      including `levels` prefs, status, progress messages, blocking/busy state and close cleanup.
- [ ] Add tests with a fake meter/sidecar and fake USB session for scan routing, snapshot trims, apply, undo,
      cancel and failure restoration.
- [ ] Keep the offline demo honest (no audio/Floor); if the wording changes, update its notices and tests.
- [ ] Update docs and the manual; the Python oracle is no longer the place to run Levels.

### 1.3 Floor look / Art packs — not implemented in TypeScript

`livePortActions` still answers `floor` and `lookSave` with unavailable notices. `live_floor.py` and `floor_send.py`
remain the only implementation, and the send path invokes the pinned `hx-unbound-floor` tool
(`helix-floor/floor/auto/floor_look.py`).

- [ ] Implement a TypeScript `LiveFloorService` (and the `ports.floor` adapter) covering the Floor look state,
      look save, local settings/look persistence, Art pack listing, download/cancel/dismiss, readiness checks and the
      page messages currently produced by `live_floor.py` / `floor_send.py`.
- [ ] Decide and document the boundary for the pinned Floor tool: port the `floor_send.py` orchestration and keep
      invoking the submodule's `floor_look.py` for the actual Floor transfer, or port the tool commands as well. Wire
      `floor` and `lookSave` in the live session and emit the `floor` messages at boot and after changes.
- [ ] Add tests with a fake Floor tool process for readiness, pack state, send/plan success and failure, cancel,
      settings persistence and close cleanup. Keep the contract tests for the real tool where present.
- [ ] Update the packaging boundary if the tool invocation changes; the bundle still stages
      `lib/hx-unbound-floor`.
- [ ] Validate against an HX Unbound Floor unit and developer `.live.json` if hardware is available.
- [ ] Update docs and the manual.

## 2. Retire the Python oracle (Phase 6F)

The default app already avoids Python HTTP, but the forced oracle path is still selectable with
`HX_UNBOUND_TS_DEMO=0` / `HX_UNBOUND_FORCE_PYTHON=1`, and the full Python backend is still packaged.

- [ ] After Levels, Floor look/Art packs and A/B parity are settled, remove the forced-Python mode selection and the
      Python backend spawn path (`BackendProcessManager`, `BackendBootstrap`, backend URL state, the `SessionIpcController`
      HTTP fallback and any `/api/*` proxy behavior that exists only for the oracle).
- [ ] Retire `lib/legacy/src/http_server.py`, `workbench_demo.py` and the Python session/demo/live modules from the
      runtime and package. Decide explicitly whether oracle-only Python may stay as a developer test tool or must be
      deleted; either way it must not ship.
- [ ] Replace Python-oracle tests and probes (`lib/legacy/tests`, `test/backend*.test.js` and source-text guards) with
      TypeScript behavior tests or golden fixtures. Keep the parity fixtures that still prove TS output matches the old
      implementation.
- [ ] Stop `scripts/bundle-backend.py` from copying all of `lib/legacy/src`; ship only the slim NAM sidecar, its Python
      modules, `lib/nam`, requirements and any Floor tools that are still required.
- [ ] Update `AGENTS.md`, `README.md`, `docs/*` and the EN/FR manuals to remove the forced-oracle instructions and the
      claim that the Python backend is still a runtime path.
- [ ] Remove the Linux `test_floor_send_window.py` exclusion once the Python window/launcher code is retired.

## 3. Slim the NAM sidecar (Phase 6D)

`sidecar/nam/server.py` currently inserts `lib/legacy/src` on `sys.path` and imports the required modules from there.
The bundled tree therefore still contains all 50 legacy Python modules. The transitive set the sidecar needs today is:
`nam_convert`, `nam_level_measure`, `nam_light`, `nam_optimize`, `nam_ab_render`, `nam_tools` and `nam_inventory`.

- [ ] Move the sidecar-required NAM modules (and any helper modules they import) under `sidecar/nam/` and remove the
      dependency on `lib/legacy/src` from `server.py`.
- [ ] Keep the converter in `lib/nam/`, the training pins, and the checkout/packaged path rules working; update
      `PathResolver`, `paths.ts`, `scripts/bundle-backend.py` and the sidecar README to describe the new layout.
- [ ] Re-run the NAM sidecar client/converter/measure/render tests and add a test that the sidecar can start without
      the legacy Python tree present.
- [ ] Update `sidecar/nam/README.md`; it still says the rest of the Python backend is the runtime path.

## 4. Quality, tests and documentation

- [ ] Bring remaining files under the SPEC size targets: no file > 350 lines (hard ceiling), and Phase 2/4 service
      files should be ≤ 250. Currently several physical line counts exceed those targets (for example
      `src/main/services/LibraryRepository.ts`, `src/main/app/Application.ts`,
      `src/renderer/workbench/services/LevelsService.ts`, `LayoutViewService.ts`, `FloorLookService.ts`,
      `src/domain/backend/tone3000/session.ts`). Lint currently enforces only a 350-line warning with comments/blanks
      skipped, so audit and split these against the stricter SPEC rule.
- [ ] Audit method lengths (≤ 35 lines) and nesting depth (≤ 2) in the files touched by the remaining work; lint
      clean is not a substitute for the SPEC review.
- [ ] Add test coverage reporting and verify the SPEC target for `src/domain/workbench/**` and the Phase 4 services
      (100%), or record and justify any exception. Add missing behavior tests rather than source-text guards where
      possible.
- [ ] Extend Electron smoke coverage beyond the TS demo (at least the mock-USB/live path if it can run without
      hardware) and check both Workbench and Focus pages after renderer changes.
- [ ] Update `AGENTS.md`, `README.md`, `docs/FRONTEND.md`, `docs/CHANGES.md`, `docs/FLOOR-WORKFLOW.md`,
      `docs/README.md` and the EN/FR manuals for A/B, Levels, Floor look/Art packs and the oracle retirement; regenerate
      both manuals' PDFs, printing the French manual separately if a combined Electron print fails.
- [ ] Keep test counts in docs current after each change. Current baseline: 342 Vitest tests, 78 passing / 2 skipped
      Node tests, 536 passing / 17 skipped pytest tests with 50 subtests.
- [ ] Before finishing: remove scratch files, `__pycache__` and `.pytest_cache`, review the complete uncommitted diff,
      and leave no commit unless explicitly requested.

## 5. Completion definition

- [ ] All Phase 6.1 matrix modules are either pure TypeScript or in the slim PyTorch/audio sidecar; the default app
      has no Python HTTP/session process and no forced-oracle path.
- [ ] Levels, A/B Hear and Floor look/Art packs work in the live TypeScript session (or have a documented, tested
      decision that they cannot).
- [ ] `npm run typecheck`, `npm run lint`, `npm run build`, `npm run test:unit`, `npm test`,
      `HX_UNBOUND_TS_DEMO_SMOKE=1 node --test test/electron-ts-demo.test.js`, and pytest all pass.
- [ ] Docs and manuals match the final runtime/package layout and feature set.

Mark this file complete only when every `SPEC.md` acceptance criterion above is satisfied.
