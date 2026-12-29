# Quickstart: Validating Phase 6 Completion

This guide proves the feature through its external behavior and the repository's verification gates. Contracts live
in [`contracts/`](./contracts/) and records/states are described in [`data-model.md`](./data-model.md). Commands are
run from the repository root unless noted.

## Prerequisites

- Node.js 22 or newer, npm, and the repository's development dependencies.
- HX Edit 3.82 resources for catalog-dependent tests and Electron smokes. Set `HX_EDIT_RES` to that `res` directory.
- A display for Electron smoke tests.
- Optional: a Helix Floor with HX Unbound Floor firmware and PC audio output for hardware validation.
- Optional: training tools (`HX_EDIT_NAM_TRAIN_PYTHON` or the downloaded trainer) for the A/B and optimizer paths.

For the examples below, use the local catalog location where applicable:

```bash
export HX_EDIT_RES="$HOME/.cache/hx-edit-3.82/res"
npm install
npm run build
```

## 1. Static and unit gates

```bash
npm run typecheck
npm run lint
npm run test:unit
npm run format:check
```

Expected: no TypeScript errors, no lint warnings, all Vitest tests pass, and Prettier reports no changes.

## 2. A/B Hear

```bash
npx vitest run test/unit/live-listen*.test.ts test/unit/live-optimize-service.test.ts
```

Expected coverage details:

- Source selection chooses a recorded guitar take, or the NAM input, or reports that neither exists.
- Cache keys include source/capture/version inputs and reuse compatible pairs.
- Original plays before optimized; a recognizable Floor playback device is refused.
- Stop, error and close paths cancel rendering, stop playback and report the right state.
- Missing training tools can be resolved and retried.

On a real Floor and PC output when available, run the app, make or select an optimized version in the NAM library,
choose **Hear**, confirm the source and observe both sides. Record the OS and audio device; leave the check recorded
as unavailable if the hardware is absent.

## 3. Levels

```bash
npx vitest run test/unit/live-levels*.test.ts
```

Expected behavior:

- A scan through a fake Floor session and fake measurement worker produces rows for the selected presets/snapshots.
- The scan restores routing, preset, snapshot, edit buffer and history on success, cancellation and failure.
- Apply changes only selected output Levels; single-preset apply stays unsaved, multi-preset apply saves and reports
  refusals.
- Undo restores the previous values and controller assignment after a simulated restart.
- Recording, removing and selecting guitar takes works with the fake audio worker; missing audio is an actionable
  error.
- The offline demo does not offer a working Levels workflow.

When a Floor is available, scan the current preset with a recorded guitar take and with the NAM input, apply one
trim, then Undo Last. Confirm no unexpected save occurred during the scan.

## 4. Floor look and Art packs

```bash
npx vitest run test/unit/floor-*.test.ts
```

Expected behavior with the fake Floor tool:

- Readiness reports missing tool, older tool contract, missing developer file, missing HX Edit resources or missing
  USB packages separately.
- Look choices persist across a service restart.
- Pack state distinguishes installed, downloading, unzipping, failed and cancelled.
- Download cancellation removes partial files; checksum mismatch leaves the previous pack in place.
- Send/plan/look events become page progress and messages; failures are errors, not success.
- A transfer refuses to start while a Level or optimizer job is active.
- Dropping the hardware lease or closing the app stops the child and records a partial/cancelled outcome.

When the tool and a Floor are available, trigger **Check the Floor again** and a small look apply. Confirm the
application stays open and the session returns after the tool finishes. A send is a longer hardware check; record it
as unavailable when the conditions are not present.

## 5. Python worker isolation and contracts

```bash
npx vitest run test/unit/nam-sidecar-client.test.ts test/unit/nam-bootstrap-paths.test.ts
.venv/bin/python -m pytest sidecar/nam/tests -q
```

Expected:

- The NAM client routes every existing RPC plus `level_ready` and `level_record`, with cancellation and structured
  failures.
- The Python worker tests start a copied worker beside only its converter and required modules, with no legacy tree.
- Conversion, measurement, optimization-failure, rendering and cancellation tests pass, or environment-dependent
  tests are explicitly skipped.

To inspect an isolated layout manually, use the bundler's `--skip-runtime` path on a supported build host, then check
that the resulting backend contains `sidecar/nam`, `lib/nam`, the Floor tool and runtime requirements but no legacy
`src` tree. Run the corresponding bundle tests in addition to this inspection.

## 6. Full repository suite

```bash
npm test
npm run test:unit
HX_EDIT_RES="$HOME/.cache/hx-edit-3.82/res" npm test
```

The Node suite includes the default Electron smoke and should not require the Python backend. The opt-in demo smoke
may still be run separately:

```bash
HX_EDIT_RES="$HOME/.cache/hx-edit-3.82/res" HX_UNBOUND_TS_DEMO_SMOKE=1 node --test test/electron-ts-demo.test.js
```

The fixture-backed live smoke runs without a Floor:

```bash
node --test test/electron-live.test.js
```

Expected: both Workbench and Focus pages boot without console errors, the live fixture is used, and the default smoke
has no forced-Python environment setting. The live smoke is skipped when the display or catalog resources are absent.

## 7. Coverage, shape and packaging gates

```bash
npm run test:coverage
npm run audit:shape
```

Expected:

- The coverage report includes the workbench domain and extracted renderer services; uncovered cases are either
  absent or listed with reasons.
- The physical-line audit reports zero files above 350 and zero main/app or Phase 4 service files above 250.
- The method/nesting audit has no unexplained exceptions.

Because the package and worker entry points changed, validate a packaged build on macOS and Windows:

```bash
# on macOS
bash scripts/build-macos.sh

# on Windows
python scripts/build-windows.py
```

Launch the installed app with isolated user data and a temporary user profile. Confirm both pages boot, the live
worker or demo starts without a Python session/HTTP backend, and the package contains the slim worker, converter,
training requirements and required Floor tool. Record any unavailable OS-specific step rather than substituting a
checkout result.

## 8. Completion evidence

Record:

- Commands run and their exact pass/fail/skip outcomes.
- Focused tests for A/B, Levels, Floor, worker isolation and coverage.
- The hardware/OS validation actually performed, or why it was unavailable.
- The final test counts in repository documentation.
- The absence of forced-Python modes, legacy package paths and stale "not wired" claims in both manuals.

The feature is ready to mark complete only when the verification gates in the plan pass and the generated PDFs match
the final manual HTML.
