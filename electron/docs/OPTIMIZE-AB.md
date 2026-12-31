# Optimization and A/B

**Status:** wired into the live Electron session. The library's version panel can make a Pedal, Light 16 or Light 14
version, show its progress and cancel it; **Hear** renders and plays a loudness-matched original/version pair on the
PC. The offline demo does not run these jobs and withholds A/B Hear with an explanation.

## What happens in the app

- **Pedal** is offered for captures whose gear is a pedal. `nam_optimize` fits a compact pedal model with
  helix-lt-nam's `nam_pedal.py`.
- **Light 16** and **Light 14** keep the first 16 or 14 of a capture's 23 layers (`nam_light` / `nam_refine.py`). They
  need a Floor firmware with the matching NAM Lite 16/14 block to play.
- The original `.nam` and every version stay together in the library; the original is never overwritten. A job writes
  a temporary result and transfers it into the library only when it finishes successfully.
- The first job offers a one-time download of the training tools: the pinned helix-lt-nam helper scripts and a
  training Python with PyTorch and Neural Amp Modeler (about 1.4 GB installed). Progress uses the same Workbench poll
  channel as Levels; Cancel terminates the child process.
- **Hear** uses the last guitar recorded in Levels, or NAM's input file. `nam_ab_render.py` runs the original and the
  version in the training Python, matches them to the same BS.1770 loudness and lowers both together if either would
  clip. It plays the original then the version on the PC. This is a listening aid, not a measurement of accuracy.
- The status line reports the fit error (for example an ESR) where one exists. That number is not a perceptual
  accuracy percentage.

## Where things live

| Piece                       | Path                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| Optimizer and light trainer | `sidecar/nam/nam_optimize.py`, `nam_light.py`                                              |
| A/B render                  | `sidecar/nam/nam_ab_render.py`                                                             |
| Training-tool download      | `sidecar/nam/nam_tools.py` + `sidecar/nam/requirements-train.txt`                          |
| Live job/status wiring      | `src/main/services/LiveOptimizeService.ts`, `LiveListenService.ts`, `LiveSessionWorker.ts` |
| Versions in the library     | `src/main/services/LibraryRepository.ts`, `src/domain/backend/session/libraryActions.ts`   |
| Version slots on the Floor  | `src/main/services/LiveSlotService.ts` and the `src/domain/backend/live/` slots ports      |

The training tools live in `<HX Edit NAM>/train-venv` and the helper checkout beside the converter. The app mounts
those under `~/Library/Application Support/HX Edit NAM/` on macOS and `%LOCALAPPDATA%\HX Edit NAM\` on Windows.
`HX_EDIT_NAM_TRAIN_PYTHON` can point at a training Python that is already installed.

## Boundaries and evidence

- The optimizer and A/B code is wired and covered by offline tests, but the heavy packages are downloaded only on
  first use. A machine where those pinned packages cannot be installed (or a training Python without `torch`) gets a
  clear job error; the rest of the app still starts.
- A/B playback is on the PC. Sending the two versions through the Floor's own amp and cab is not built.
- Hear uses the last guitar recorded in Levels, or NAM's input file when that is usable, and names the source. It
  renders a matched original/optimized pair, reuses a compatible cached pair and regenerates when its inputs change.
  Playback is original then optimized. When the output is identifiable as the Floor, Hear refuses and asks for PC
  speakers or headphones; no audio is sent to the Floor. Stop cancels rendering and playback, and closing the session
  stops playback and removes partial output.
- The live session does not silently swap a block's engine: the version's block model and its capture slot are set
  together and the change is an edit-buffer edit. The Pedal/Light block has to be declared by the connected firmware.
- The offline demo has no optimizer, training, version slots or PC playback. **Hear** is permanently unavailable
  there (the status reports `can_train: false` and no listening source); it is a live-session capability, not a
  hidden legacy-mode fallback.
- Hardware listening evidence is still required for each firmware pairing. The tests use a fake unit and a fake
  renderer, not a microphone or a real Floor.

See [FLOOR-WORKFLOW.md](FLOOR-WORKFLOW.md) for the live actions and the [user manual](guide/manual-en.html) for the
user-facing steps.
