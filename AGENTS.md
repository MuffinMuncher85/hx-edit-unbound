# AGENTS.md

Standalone **Electron + React 19 + strict TypeScript** desktop editor (**HX Edit Unbound**) for the Line 6 Helix Floor,
backed by a slim Python NAM/audio sidecar (`sidecar/nam/`) and pinned Floor tools (`lib/hx-unbound-floor/`).
The Floor is optional: the offline demo and test suites run with no hardware and no network.

- Architecture, process topology, ADRs, and packaging boundaries: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Player guides and manuals: [docs/README.md](docs/README.md)

## Environment Setup

- **Prerequisites**: Node.js 22+, npm, Python 3.10+ (for `.venv`), git submodules.
- **Install everything** (npm packages + `.venv` sidecar deps + Floor submodule):
  ```bash
  npm install
  ```
- **Run app**: `npm start` (builds main, preload, and renderer, then launches Electron).
- **Force offline demo**: `HX_UNBOUND_TS_DEMO=1 npm start`.
- **HX Edit 3.82 catalog** (optional for local/smoke checks): pass `HX_EDIT_RES="/path/to/HX Edit/res"`.

## Commands

### File-Scoped (Preferred — Fast Feedback)

```bash
npx vitest run --config config/vitest.config.ts test/unit/<file>.test.ts
node --test test/<file>.test.js
.venv/bin/python -m pytest sidecar/nam/tests/test_<file>.py -q
npx eslint src/path/to/file.ts
npx prettier --check src/path/to/file.ts
```

### Full Suite (Before Finishing / When Requested)

```bash
npm run typecheck
npm run lint
npm run format:check
npm run audit:shape
npm run test:unit          # 82 Vitest files (630 tests)
npm test                   # Node tests (68 pass, 3 Electron smokes skip without HX_EDIT_RES)
.venv/bin/python -m pytest -q  # 36 sidecar pytest tests
npm run build              # tsc (main + preload) + Vite (renderer)
```

### Packaging (Target OS Only)

- macOS `.dmg`: `npm run dist:mac` (`scripts/build-macos.sh`)
- Windows NSIS `.exe`: `npm run dist:win` (`scripts/build-windows.py`)
- Backend bundle only: `npm run bundle:backend` (pass `--skip-runtime` to omit `uv` Python runtime)

## Code Style & Standards

- **Strict TypeScript** (`allowJs: false`, `noUncheckedIndexedAccess: true`, no `any`).
- **Shape ceilings** (`npm run audit:shape`): ≤ 350 code lines/file (≤ 250 for `src/main/services/`,
  `src/main/app/`, `src/renderer/workbench/services/`), ≤ 35 code lines/function, max nesting depth 2 (use guard
  clauses). Comments and blank lines are excluded from the count.
- **Formatting**: Prettier (`npm run format`, 120 columns, double quotes). Python and `sidecar/nam/vendor/` are
  excluded from Prettier.
- **Line endings**: `.gitattributes` pins LF for `*.sh`/`*.yml` and CRLF for `*.bat`/`*.cmd`/`*.ps1`/`*.iss`.
- **Comments**: Every TSX/Typescript file a detailed purpose comment section at the top of the file to explain what it does. Each function/method needs a 1-2 line comment to briefly state it's purpose and functionality.

## Project Structure

- `src/main/` — Electron main process: composition root (`bootstrap.ts`), lifecycle (`app/`), sender-checked IPC
  (`ipc/`), OS/hardware/sidecar adapters (`services/`, `services/floor/`), and USB worker threads (`workers/`).
- `src/preload/` — Typed `contextBridge` API (`window.hxApi`, `window.hxToneKey`).
- `src/shared/` — IPC channels, protocol commands/messages, and DTOs (no Electron/Node/DOM imports).
- `src/domain/` — Pure TypeScript business logic: `workbench/` (chain, layout, history, levels, library, presets) and
  `backend/` (catalog, `.hlx`, IR/WAV, USB protocol, demo/live sessions, TONE3000). No Electron/DOM/`fs` imports.
- `src/renderer/` — React 19 + TSX UI (`workbench.html`, `focus_view.html`, `app.tsx`, CSS, static images).
- `sidecar/nam/` — JSON-RPC stdio NAM/audio worker, its `tests/`, and vendored converter (`vendor/helix-lt-nam/`).
- `lib/hx-unbound-floor/` — Pinned git submodule for Floor look/Art-pack transfers (`floor_look.py`).
- `config/` — Per-process `tsconfig.*.json`, `vitest.config.ts`, `shape-baseline.json`, `electron-builder.config.cjs`.
- `scripts/` — Setup, backend bundler, macOS/Windows packagers, `audit-shape.mjs`.
- `test/` — Node wiring/smoke tests (`test/*.test.js`), Vitest unit tests (`test/unit/`), frozen parity fixtures.

## Code Patterns

### Good Patterns

- Composition root & DI: `src/main/bootstrap.ts`
- Sender-checked IPC controller: `src/main/ipc/SessionIpcController.ts`
- Pure domain module (zero I/O): `src/domain/workbench/chain/chain.ts`
- Sidecar stdio client: `src/main/services/NamSidecarClient.ts`

### Avoid

- `src/renderer/legacy/` — Retired HX Edit-injected views; never load, import, or package.
- Reintroducing a Python session/HTTP backend or `PATH` Python lookups (`PythonRuntimeLocator` intentionally skips `PATH`).
- Importing Electron, DOM, or `node:fs` inside `src/domain/` or `src/shared/`.
- Reading or writing real player data (`~/Library/Application Support/HX Edit NAM` or `%LOCALAPPDATA%`) in tests.

## Testing & Data Isolation

- **Isolation**: `sidecar/nam/tests/conftest.py` redirects `LOCALAPPDATA` to a temp dir and clears `HX_EDIT_NAM_*`.
  All new tests must use temporary isolated directories.
- **Guard tests**: `test/*.test.js` and `test/unit/source-shape.test.ts` pin wiring and shape rules—update matching
  assertions when moving or renaming files, and prefer behavior tests for new features.
- **Coverage**: `npm run test:coverage` writes HTML/JSON reports to `coverage/` (gitignored).

## Security & Secrets

- Never commit firmware, installers (`*.dmg`, `*.exe`), `settings.json`, `**/art/`, or `tone3000-publishable-key`.
- Secrets live in the user's app data folder (`ToneKeyStore.ts`) or environment variables—never hardcode or log them.

## Permissions

### Allowed Without Prompting

- Read files, search code, list directories.
- Run file-scoped typecheck, lint, Prettier check, shape audit, and unit/pytest tests.

### Require Approval First

- Installing or upgrading packages (`npm install`, `npm add`, `.venv` changes).
- Git mutations (`git commit`, `git push`, branch/history rewrites).
- Deleting directories or modifying CI/CD workflows (`.github/workflows/`).

## Finishing a Change

1. Update matching docs if behavior or layout changed (`docs/ARCHITECTURE.md`, `README.md`, `docs/*.md`, and regenerate
   EN/FR manual PDFs when `docs/guide/manual-*.html` changes).
2. Run the relevant verification commands and `git diff --check`.
3. Remove scratch files and `__pycache__`/`.pytest_cache` artifacts.
4. When blocked or if tests fail repeatedly on an unclear contract, stop and ask a clarifying question.
