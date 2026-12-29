// The live session's one-time training-tools download job and the pending action it retries when ready.

import { existsSync } from "node:fs";

import type { INamProcessor, NamJobProgress } from "../../domain/backend/nam";
import { notice } from "../../domain/backend/session/messages";
import type { ServerMessage } from "../../shared/protocol/messages";
import { cancelledError, errorText, jobFields } from "./LiveOptimizeShared";
import type { LiveOptimizeService } from "./LiveOptimizeService";

/** Implements the `downloadTools` helper in the live optimize tools module. */
export function downloadTools(service: LiveOptimizeService): ServerMessage[] {
  if (service.toolsJob && service.toolsJob["running"] === true) return [];
  const processor = service.processor;
  const converter = service.converterPath;
  if (!processor || !converter) return notice("Training tools are not available in this live session yet.");
  if (!existsSync(converter)) {
    return notice("The bundled NAM converter is missing; the training tools cannot be installed.");
  }
  service.toolsAsk = null;
  service.toolsJob = { running: true, step: 0, steps: 0, text: "Starting the download" };
  const jobId = service.nextJobId("tools");
  service.toolsJobId = jobId;
  service.track(runTools(service, processor, converter, jobId));
  return [];
}

/** Runs the tools. */
async function runTools(
  service: LiveOptimizeService,
  processor: INamProcessor,
  converter: string,
  jobId: string,
): Promise<void> {
  try {
    const result = await processor.toolsDownload(
      { converter },
      {
        jobId,
        /** Reports training-tool download progress to the optimizer service. */
        onProgress: (progress) => onToolsProgress(service, progress),
      },
    );
    const failed = Boolean(result["error"] || result["cancelled"]);
    finishTools(service, result);
    if (failed) service.pending = null;
    else retryPending(service);
  } catch (error) {
    service.pending = null;
    failTools(service, error);
  } finally {
    if (service.toolsJobId === jobId) service.toolsJobId = "";
  }
}

/** Handles the tools progress event. */
function onToolsProgress(service: LiveOptimizeService, progress: NamJobProgress): void {
  if (service.closed) return;
  const fields = jobFields(progress);
  const previous = service.toolsJob ?? {};
  const running =
    typeof fields["running"] === "boolean"
      ? fields["running"]
      : fields["done"] || fields["error"]
        ? false
        : previous["running"] !== false;
  service.toolsJob = { ...previous, ...fields, running };
  service.notifyStatus();
}

/** Implements the `finishTools` helper in the live optimize tools module. */
function finishTools(service: LiveOptimizeService, result: Record<string, unknown>): void {
  service.toolsJob = { ...(service.toolsJob ?? {}), ...result, running: false };
  service.notifyStatus();
  service.emitMessages?.(service.library.messages());
}

/** Implements the `failTools` helper in the live optimize tools module. */
function failTools(service: LiveOptimizeService, error: unknown): void {
  const cancelled = cancelledError(error);
  const text = cancelled ? "Download cancelled." : errorText(error);
  service.toolsJob = {
    ...(service.toolsJob ?? {}),
    running: false,
    error: text,
    ...(cancelled ? { cancelled: true } : {}),
  };
  service.notifyStatus();
  service.emitMessages?.(service.library.messages());
}

/** Implements the `retryPending` helper in the live optimize tools module. */
function retryPending(service: LiveOptimizeService): void {
  const pending = service.pending;
  service.pending = null;
  if (!pending) return;
  const messages =
    pending.kind === "listen"
      ? service.listen.listenAction(pending.identity, pending.key)
      : pending.kind === "optimize"
        ? service.versions.optimizeAction(pending.identity, pending.key)
        : service.versions.lightAction(pending.identity, pending.spec);
  if (messages.length) service.emitMessages?.(messages);
}

/** Cancels the tools. */
export function cancelTools(service: LiveOptimizeService): ServerMessage[] {
  if (service.toolsJobId) service.processor?.cancel(service.toolsJobId);
  return [];
}

/** Removes the tools. */
export function removeTools(service: LiveOptimizeService): ServerMessage[] {
  try {
    service.probe.remove();
  } catch (error) {
    return notice(errorText(error));
  }
  service.toolsJob = null;
  service.toolsJobId = "";
  service.toolsAsk = null;
  return service.library.messages();
}

/** Implements the `dismissTools` helper in the live optimize tools module. */
export function dismissTools(service: LiveOptimizeService): ServerMessage[] {
  service.toolsAsk = null;
  return [];
}
