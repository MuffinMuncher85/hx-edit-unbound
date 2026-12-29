// The live lighter-version job: validate the layer target, run the NAM sidecar's job with the selected
// training length, keep the Floor-block version and report progress.

import { mkdirSync } from "node:fs";
import { join } from "node:path";

import type { INamProcessor, NamJobProgress, NamOptimizeOutput } from "../../domain/backend/nam";
import type { CatalogEntry } from "../../domain/backend/library";
import { notice } from "../../domain/backend/session/messages";
import type { ServerMessage } from "../../shared/protocol/messages";
import { LIGHT_STEPS, STANDARD_STEPS, cancelledError, errorText, jobFields, unlinkQuiet } from "./LiveOptimizeShared";
import type { LiveVersionJobs } from "./LiveVersionJobs";

/** Implements the `launchLightJob` helper in the live light job module. */
export function launchLightJob(
  jobs: LiveVersionJobs,
  identity: string,
  layers: string,
  quality: string,
  entry: CatalogEntry,
): ServerMessage[] {
  const capture = jobs.library.repository.originalPath(identity, entry);
  if (!capture) return notice("This capture has no original .nam file to train from.");
  const processor = jobs.processor;
  const converter = jobs.converterPath;
  if (!processor || !converter) return notice("Training tools are not available in this live session yet.");
  const output = join(jobs.workspace, `${identity}.light${layers}.part`);
  try {
    mkdirSync(jobs.workspace, { recursive: true });
  } catch (error) {
    jobs.light = { id: identity, error: errorText(error), running: false };
    return notice(errorText(error));
  }
  const key = "light" + layers;
  const jobId = jobs.nextJobId("light");
  jobs.lightJobId = jobId;
  jobs.light = {
    id: identity,
    key,
    running: true,
    step: 0,
    steps: LIGHT_STEPS[quality] ?? STANDARD_STEPS,
    layers: Number(layers),
    quality,
  };
  jobs.track(runLightJob(jobs, processor, converter, jobId, identity, layers, quality, capture, output));
  return [];
}

/** Runs the light job. */
async function runLightJob(
  jobs: LiveVersionJobs,
  processor: INamProcessor,
  converter: string,
  jobId: string,
  identity: string,
  layers: string,
  quality: string,
  capture: string,
  output: string,
): Promise<void> {
  const key = "light" + layers;
  const steps = LIGHT_STEPS[quality] ?? STANDARD_STEPS;
  try {
    const result = await processor.optimize(
      {
        fitter: "",
        capture,
        source: capture,
        version: key,
        output,
        converter,
        layers: Number(layers),
        steps,
      },
      // Reports light-model optimization progress to the job tracker.
      { jobId, onProgress: (progress) => onLightProgress(jobs, progress, identity, key) },
    );
    keepLight(jobs, identity, layers, key, output, result);
  } catch (error) {
    failLight(jobs, identity, layers, key, output, error);
  } finally {
    if (jobs.lightJobId === jobId) jobs.lightJobId = "";
  }
}

/** Handles the light progress event. */
function onLightProgress(jobs: LiveVersionJobs, progress: NamJobProgress, identity: string, key: string): void {
  if (jobs.closed) return;
  const state: Record<string, unknown> = {
    ...(jobs.light ?? {}),
    ...jobFields(progress),
    id: identity,
    key,
  };
  state["running"] = !state["done"] && !state["error"];
  jobs.light = state;
  jobs.notify();
}

/** Implements the `failLight` helper in the live light job module. */
function failLight(
  jobs: LiveVersionJobs,
  identity: string,
  layers: string,
  key: string,
  output: string,
  error: unknown,
): void {
  unlinkQuiet(output);
  jobs.light = {
    ...(jobs.light ?? {}),
    id: identity,
    key,
    layers: Number(layers),
    running: false,
    error: errorText(error),
    ...(cancelledError(error) ? { cancelled: true } : {}),
  };
  jobs.notify();
}

/** Implements the `keepLight` helper in the live light job module. */
function keepLight(
  jobs: LiveVersionJobs,
  identity: string,
  layers: string,
  key: string,
  output: string,
  result: NamOptimizeOutput,
): void {
  const state: Record<string, unknown> = {
    ...(jobs.light ?? {}),
    ...result,
    id: identity,
    key,
    layers: Number(layers),
    running: false,
    done: true,
  };
  const versionKey = key === "light16" || key === "light14" ? key : null;
  if (versionKey === null) {
    unlinkQuiet(output);
    jobs.light = state;
    jobs.notify();
    jobs.emit(notice("That layer count has no Floor block; the trained file was not kept."));
    return;
  }
  commitLight(jobs, identity, versionKey, output, result, state);
}

/** Commits the light. */
function commitLight(
  jobs: LiveVersionJobs,
  identity: string,
  versionKey: string,
  output: string,
  result: NamOptimizeOutput,
  state: Record<string, unknown>,
): void {
  try {
    const metric = result.after;
    jobs.library.repository.addVersion(identity, versionKey, output, {
      ...(typeof metric === "number" ? { error: metric } : {}),
      ...(typeof result.converter === "string" ? { converter: result.converter } : {}),
    });
    unlinkQuiet(output);
    jobs.light = { ...state, key: versionKey };
    jobs.notify();
    jobs.emit(jobs.library.messages());
  } catch (error) {
    unlinkQuiet(output);
    const text = `Could not keep the lighter version: ${errorText(error)}`;
    jobs.light = { ...state, error: text };
    jobs.notify();
    jobs.emit(notice(text));
  }
}
