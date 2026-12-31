// The live optimize job: validate the target version, run the NAM sidecar's optimize job, keep the
// produced version and report progress.

import { mkdirSync } from "node:fs";
import { join } from "node:path";

import type { INamProcessor, NamJobProgress, NamOptimizeOutput } from "../../domain/backend/nam";
import type { CatalogEntry } from "../../domain/backend/library";
import { notice } from "../../domain/backend/session/messages";
import type { ServerMessage } from "../../shared/protocol/messages";
import {
  STANDARD_STEPS,
  cancelledError,
  errorText,
  jobFields,
  unlinkQuiet,
  type OptimizeKey,
} from "./LiveOptimizeShared";
import type { LiveVersionJobs } from "./LiveVersionJobs";

/** Implements the `launchOptimizeJob` helper in the live optimize job module. */
export function launchOptimizeJob(
  jobs: LiveVersionJobs,
  identity: string,
  key: OptimizeKey,
  entry: CatalogEntry,
): ServerMessage[] {
  const capture = jobs.library.repository.originalPath(identity, entry);
  if (!capture) return notice("This capture has no original .nam file to train from.");
  const processor = jobs.processor;
  const converter = jobs.converterPath;
  if (!processor || !converter) return notice("Training tools are not available in this live session yet.");
  const output = join(jobs.workspace, `${identity}.${key}.part`);
  try {
    mkdirSync(jobs.workspace, { recursive: true });
  } catch (error) {
    jobs.optimize = { id: identity, key, error: errorText(error), running: false };
    return notice(errorText(error));
  }
  const jobId = jobs.nextJobId("optimize");
  jobs.optimizeJobId = jobId;
  jobs.optimize = {
    id: identity,
    key,
    running: true,
    step: 0,
    steps: key === "pedal" ? 0 : STANDARD_STEPS,
  };
  jobs.light = null;
  jobs.track(runOptimizeJob(jobs, processor, converter, jobId, identity, key, capture, output));
  return [];
}

/** Runs the optimize job. */
async function runOptimizeJob(
  jobs: LiveVersionJobs,
  processor: INamProcessor,
  converter: string,
  jobId: string,
  identity: string,
  key: OptimizeKey,
  capture: string,
  output: string,
): Promise<void> {
  try {
    const result = await processor.optimize(
      {
        fitter: "",
        capture,
        source: capture,
        version: key,
        output,
        converter,
      },
      {
        jobId,
        /** Reports version optimization progress to the job tracker. */
        onProgress: (progress) => onOptimizeProgress(jobs, progress, identity, key),
      },
    );
    keepOptimize(jobs, identity, key, output, result);
  } catch (error) {
    failOptimize(jobs, identity, key, output, error);
  } finally {
    if (jobs.optimizeJobId === jobId) jobs.optimizeJobId = "";
  }
}

/** Handles the optimize progress event. */
function onOptimizeProgress(jobs: LiveVersionJobs, progress: NamJobProgress, identity: string, key: string): void {
  if (jobs.closed) return;
  const state: Record<string, unknown> = {
    ...(jobs.optimize ?? {}),
    ...jobFields(progress),
    id: identity,
    key,
  };
  state["running"] = !state["done"] && !state["error"];
  jobs.optimize = state;
  jobs.notify();
}

/** Implements the `failOptimize` helper in the live optimize job module. */
function failOptimize(jobs: LiveVersionJobs, identity: string, key: string, output: string, error: unknown): void {
  unlinkQuiet(output);
  jobs.optimize = {
    ...(jobs.optimize ?? {}),
    id: identity,
    key,
    running: false,
    error: errorText(error),
    ...(cancelledError(error) ? { cancelled: true } : {}),
  };
  jobs.notify();
}

/** Implements the `keepOptimize` helper in the live optimize job module. */
function keepOptimize(
  jobs: LiveVersionJobs,
  identity: string,
  key: OptimizeKey,
  output: string,
  result: NamOptimizeOutput,
): void {
  const state: Record<string, unknown> = {
    ...(jobs.optimize ?? {}),
    ...result,
    id: identity,
    key,
    running: false,
    done: true,
  };
  try {
    const metric = key === "pedal" ? result.esr : result.after;
    jobs.library.repository.addVersion(identity, key, output, {
      ...(typeof metric === "number" ? { error: metric } : {}),
      ...(typeof result.converter === "string" ? { converter: result.converter } : {}),
    });
    unlinkQuiet(output);
    jobs.optimize = state;
    jobs.notify();
    jobs.emit(jobs.library.messages());
  } catch (error) {
    unlinkQuiet(output);
    const text = `Could not keep the ${key} version: ${errorText(error)}`;
    jobs.optimize = { ...state, error: text };
    jobs.notify();
    jobs.emit(notice(text));
  }
}
