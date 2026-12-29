# Contract: NAM Worker Level Audio RPCs

The NAM worker is the existing newline-delimited JSON-RPC stdio process in `sidecar/nam/server.py`. Requests use
`{ "id": <request-id>, "method": <string>, "params": <object> }`. Progress notifications are
`{ "method": "progress", "params": { "jobId": <string>, "stage": <string>, ... } }`. Every request receives exactly
one success or error response. `cancel` addresses the job ID.

This feature adds two job methods and reuses the existing measurement method. Protocol framing and version remain
unchanged. New payloads are declared in `src/domain/backend/nam.ts` and validated in Python.

## `level_ready`

Purpose: verify that the Python audio dependencies and the Floor USB audio device are usable before the page starts a
recording countdown.

Request:

```json
{
  "id": "nam-1",
  "method": "level_ready",
  "params": { "jobId": "level-ready-1" }
}
```

Result:

```json
{ "ok": true }
```

Expected failure (not an RPC error and not a traceback):

```json
{ "ok": false, "error": "The Floor is not available as a USB audio device." }
```

The worker validates that numpy, sounddevice and soundfile import and that the known Floor audio devices can be
opened. A missing dependency, missing device or busy device is an actionable failure. `jobId` is optional; when
present it can be cancelled.

## `level_record`

Purpose: capture the player's guitar take, optionally retaining a two-second test signal for Level scans.

Request:

```json
{
  "id": "nam-2",
  "method": "level_record",
  "params": {
    "jobId": "level-record-1",
    "seconds": 10.0,
    "keepPath": "/absolute/app-data/level-guitars/take.wav"
  }
}
```

- `seconds` defaults to 10 and must be between 1 and 30.
- `keepPath` is optional. When present it must be an absolute path in the app-managed Level takes folder; the worker
  writes a 48 kHz mono float WAV of the selected two-second excerpt.
- The worker must report whether any recording began (progress event) and must emit the final result exactly once.
- The result is one of:

```json
{ "ok": true, "peak": -12.3, "playing": 8.4, "kept": true, "path": "/absolute/.../take.wav" }
```

```json
{ "ok": false, "error": "Not enough playing came in (at least 3 seconds)." }
```

A cancelled recording returns the existing `cancelled` RPC error and must not leave a complete WAV at `keepPath`. A
partial take is removed before the cancellation response. Recording cancellation is cooperative at audio-block
boundaries and must be observed within the current block, not only after the full countdown.

## `measure` (existing)

The existing `measure` method remains the per-snapshot scan operation. It replays the selected DI excerpt through the
Floor and returns `lufs`, `peak`, `rms`, `returned` and `seconds`, or a structured `{ "ok": false, ... }` failure.
The scan service calls it once per selected snapshot; the Level scan route is set by the session before each call.
The method is not responsible for loading presets or changing routes.

## TypeScript boundary

```ts
interface NamLevelReadyInput {
  [key: string]: unknown;
}

interface NamLevelRecordInput {
  seconds?: number;
  keepPath?: string;
  [key: string]: unknown;
}

interface NamLevelReadyOutput {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
}

interface NamLevelRecordOutput {
  ok: boolean;
  peak?: number;
  playing?: number;
  kept?: boolean;
  path?: string;
  error?: string;
  [key: string]: unknown;
}

interface INamProcessor {
  levelReady(input?: NamLevelReadyInput, options?: NamJobOptions): Promise<NamLevelReadyOutput>;
  levelRecord(input: NamLevelRecordInput, options?: NamJobOptions): Promise<NamLevelRecordOutput>;
  measure(input: NamMeasureInput, options?: NamJobOptions): Promise<NamMeasureOutput>;
  // existing conversion, optimization, rendering, tools and disposal methods
}
```

The client maps `levelReady` to `level_ready` and `levelRecord` to `level_record`. It keeps the existing request-id
correlation, per-job cancellation and stderr handling. No binary payload is base64-encoded in JSONL.

## Validation and test obligations

- Reject non-object params, missing methods, invalid seconds and invalid `keepPath` with `invalid_params`.
- A cancelled record must produce exactly one response and must not leave a valid kept take behind.
- Audio-device failures must be player-readable and must not crash the worker.
- Node tests cover routing, structured results, cancellation and failure. Python tests cover the real functions'
  readiness, record and measurement paths, using device injection/fakes for no-hardware runs.
