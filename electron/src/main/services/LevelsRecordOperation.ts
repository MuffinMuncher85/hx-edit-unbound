// Level guitar recording and removal: countdown, the NAM audio worker, local take persistence and
// cancellation cleanup. The service owns the single-job state around these steps.

import type { NamJobProgress, NamLevelRecordOutput } from "../../domain/backend/nam";
import type { ServerMessage } from "../../shared/protocol/messages";
import { notice } from "../../domain/backend/session/messages";
import { LevelError, type LevelGuitar } from "../../domain/backend/live/levels/types";
import { cancelledError, errorText } from "./LiveOptimizeShared";
import type { LevelsRuntime } from "./LevelsRuntime";

interface Take {
  data: ReturnType<LevelsRuntime["store"]["load"]>;
  name: string;
  id: string;
  file: string;
  same: LevelGuitar | undefined;
}

/** Runs the record. */
export async function runRecord(runtime: LevelsRuntime, typed: string): Promise<void> {
  const take = prepareTake(runtime, typed);
  try {
    const result = await capture(runtime, take.file);
    if (runtime.state.cancelRequested) {
      runtime.store.deleteTake(take.file);
      runtime.state.message = "Recording cancelled.";
      return;
    }
    if (!result.ok) throw new LevelError(result.error || "Nothing came in.");
    if (!Number.isFinite(result.peak)) throw new LevelError("The recording had no usable peak.");
    await saveTake(runtime, take, result.peak as number);
    runtime.state.message = `Recorded “${take.name}”. It stays on this PC.`;
  } catch (error) {
    runtime.store.deleteTake(take.file);
    if (runtime.state.cancelRequested || cancelledError(error)) {
      runtime.state.message = "Recording cancelled.";
    } else {
      runtime.state.error = errorText(error);
      runtime.state.message = `Recording stopped: ${runtime.state.error}`;
    }
  } finally {
    runtime.state.progress = "";
    runtime.state.fraction = null;
    runtime.state.jobId = "";
  }
}

/** Implements the `prepareTake` helper in the levels record operation module. */
function prepareTake(runtime: LevelsRuntime, typed: string): Take {
  const data = runtime.store.load();
  const name = runtime.store.nameFor(typed, data);
  const same = data.guitars.find((guitar) => guitar.name.toLowerCase() === name.toLowerCase());
  const id = same?.id ?? runtime.store.newId();
  return { data, name, id, file: runtime.store.takePath(id), same };
}

/** Implements the `capture` helper in the levels record operation module. */
async function capture(runtime: LevelsRuntime, file: string): Promise<NamLevelRecordOutput> {
  const processor = runtime.processor;
  if (!processor) throw new LevelError("The NAM audio worker is not available.");
  runtime.state.jobId = runtime.nextJobId("level-ready");
  const ready = await processor.levelReady({}, { jobId: runtime.state.jobId });
  if (!ready.ok) throw new LevelError(ready.error || "The Floor’s audio is not available.");
  if (!(await countdown(runtime))) return { ok: false, error: "Cancelled." };
  runtime.state.progress = "Recording: play now… 10 s left";
  runtime.state.fraction = 0.1;
  runtime.notify();
  runtime.state.jobId = runtime.nextJobId("level-record");
  return processor.levelRecord(
    { seconds: 10, keepPath: file },
    {
      jobId: runtime.state.jobId,
      /** Reports recording progress to the Levels runtime. */
      onProgress: (progress) => recordProgress(runtime, progress),
    },
  );
}

/** Implements the `countdown` helper in the levels record operation module. */
async function countdown(runtime: LevelsRuntime): Promise<boolean> {
  for (let count = 3; count > 0; count--) {
    if (runtime.state.cancelRequested) return false;
    runtime.state.progress = `Get ready to play… ${count}`;
    runtime.state.fraction = 0;
    runtime.notify();
    await runtime.sleep(1000);
  }
  return !runtime.state.cancelRequested;
}

/** Implements the `recordProgress` helper in the levels record operation module. */
function recordProgress(runtime: LevelsRuntime, progress: NamJobProgress): void {
  if (progress["recording"] !== true) return;
  runtime.state.progress = "Recording: play now… 10 s left";
  runtime.state.fraction = 0.1;
  runtime.notify();
}

/** Saves the take. */
async function saveTake(runtime: LevelsRuntime, take: Take, peak: number): Promise<void> {
  const guitar: LevelGuitar = {
    id: take.id,
    name: take.name,
    peak,
    when: runtime.now().toISOString(),
    file: take.file,
  };
  if (take.same && take.same.file !== take.file) runtime.store.deleteTake(take.same.file);
  take.data.guitars = [...take.data.guitars.filter((item) => item.id !== take.id), guitar];
  take.data.last = take.id;
  await runtime.store.save(take.data);
}

/** Removes the guitar. */
export async function removeGuitar(runtime: LevelsRuntime, value: unknown): Promise<ServerMessage[]> {
  if (runtime.state.running) return notice("Levels is busy; wait for it or Cancel.");
  if (typeof value !== "string" || !value) return notice("That guitar recording is not available.");
  const data = runtime.store.load();
  const found = data.guitars.find((guitar) => guitar.id === value);
  if (!found) return notice("That guitar recording is not available.");
  runtime.store.deleteTake(found.file);
  data.guitars = data.guitars.filter((guitar) => guitar.id !== value);
  if (data.last === value) data.last = data.guitars.at(-1)?.id ?? null;
  try {
    await runtime.store.save(data);
    runtime.state.message = "Deleted the guitar recording.";
  } catch (error) {
    runtime.state.error = errorText(error);
    runtime.state.message = `Could not delete the recording: ${runtime.state.error}`;
  }
  runtime.notify();
  return [];
}
