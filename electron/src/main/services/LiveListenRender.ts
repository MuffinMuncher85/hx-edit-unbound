// The A/B Hear render job: render the matched pair through the NAM sidecar, keep it in the cache and start
// playback; cancellation and superseded renders are tracked through the service generation.

import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import type { INamProcessor, NamJobProgress, NamRenderInput } from "../../domain/backend/nam";
import { notice } from "../../domain/backend/session/messages";
import { jobFields } from "./LiveOptimizeShared";
import type { ListenRenders, ListenSource } from "./LiveListenSource";
import type { LiveListenService } from "./LiveListenService";
import { playListenPair } from "./LiveListenPlayback";

interface RenderArgs {
  processor: INamProcessor;
  fitter: string;
  renders: ListenRenders;
  cache: string;
  source: ListenSource;
  capture: string;
  version: string;
  identity: string;
  key: string;
  jobId: string;
  token: number;
}

export interface ListenRenderRequest {
  processor: INamProcessor;
  converter: string;
  renders: ListenRenders;
  cache: string;
  source: ListenSource;
  capture: string;
  version: string;
  identity: string;
  key: string;
}

/** Returns the listen fitter path. */
function listenFitterPath(converter: string): string {
  const pinned = join(dirname(resolve(converter)), "helix-lt-nam-fit", "tools", "nam_pedal.py");
  return existsSync(pinned) ? pinned : join(dirname(converter), "nam_pedal.py");
}

/** Renders the input. */
function renderInput(args: RenderArgs, work: string): NamRenderInput {
  return {
    fitter: args.fitter,
    capture: args.capture,
    version: args.version,
    source: args.source.path,
    out: join(work, "pair"),
    start: args.source.start,
    ...(args.source.seconds !== null ? { seconds: args.source.seconds } : {}),
    ...(args.source.peak !== null ? { peak: args.source.peak } : {}),
  };
}

/** Starts the listen render. */
export function startListenRender(service: LiveListenService, request: ListenRenderRequest): void {
  const jobId = service.nextJobId("listen");
  const token = service.generation;
  service.renderJobId = jobId;
  service.listening = {
    id: request.identity,
    key: request.key,
    running: true,
    source: request.source.name,
  };
  service.track(
    runRender(service, {
      ...request,
      fitter: listenFitterPath(request.converter),
      jobId,
      token,
    }),
  );
}

/** Cancels the listen render. */
export function cancelListenRender(service: LiveListenService): void {
  service.generation += 1;
  const jobId = service.renderJobId;
  service.renderJobId = "";
  if (jobId) service.processor?.cancel(jobId);
}

/** Runs the render. */
async function runRender(service: LiveListenService, args: RenderArgs): Promise<void> {
  let work: string | null = null;
  try {
    if (!existsSync(args.fitter)) throw new Error("This build has no helix-lt-nam tools/nam_pedal.py.");
    mkdirSync(args.renders.folder, { recursive: true });
    work = mkdtempSync(join(args.renders.folder, ".render-"));
    await args.processor.render(renderInput(args, work), {
      jobId: args.jobId,
      /** Handles the progress event. */
      onProgress: (progress) => onRenderProgress(service, progress, args),
    });
    if (!current(service, args)) return;
    keepPair(service, args, work);
  } catch (error) {
    if (current(service, args)) failRender(service, args, error);
  } finally {
    if (work) rmSync(work, { recursive: true, force: true });
    if (service.renderJobId === args.jobId) service.renderJobId = "";
  }
}

/** Implements the `keepPair` helper in the live listen render module. */
function keepPair(service: LiveListenService, args: RenderArgs, work: string): void {
  const target = join(args.renders.folder, args.cache);
  rmSync(target, { recursive: true, force: true });
  renameSync(join(work, "pair"), target);
  args.renders.prune();
  const match = args.renders.lookup(args.cache);
  if (!match) throw new Error("The render was not kept.");
  service.emit(notice("Hear: the matched original and version are ready."));
  service.emit(service.library.messages());
  playListenPair(service, args.identity, args.key, args.renders, args.cache);
}

/** Handles the render progress event. */
function onRenderProgress(service: LiveListenService, progress: NamJobProgress, args: RenderArgs): void {
  if (!current(service, args)) return;
  service.listening = {
    ...(service.listening ?? {}),
    ...jobFields(progress),
    id: args.identity,
    key: args.key,
    running: true,
    source: service.listenSource ?? args.source.name,
  };
  service.notify();
}

/** Implements the `failRender` helper in the live listen render module. */
function failRender(service: LiveListenService, args: RenderArgs, error: unknown): void {
  service.listening = {
    id: args.identity,
    key: args.key,
    running: false,
    error: errorText(error),
  };
  service.notify();
}

/** Implements the `current` helper in the live listen render module. */
function current(service: LiveListenService, args: RenderArgs): boolean {
  return !service.closed && service.generation === args.token;
}

/** Returns the error text. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
