// Applies a finished Floor tool result to floor-seen.json and the restart note. It never turns a failed
// send/look into a claim that the Floor holds something.

import type { FloorToolEvent } from "../../../domain/backend/live/floor/types";
import type { FloorToolAction, FloorToolResult } from "./FloorToolRunner";
import type { FloorFiles } from "./FloorFiles";
import { restartAfterLook, seenAfterLook, seenFromDone, seenFromStatus } from "./FloorSeen";

/** Implements the `failureEvent` helper in the floor event recorder module. */
function failureEvent(message: string): FloorToolEvent {
  return { event: "error", message, why: "error" };
}

/** Returns the record tool result. */
export async function recordToolResult(
  files: FloorFiles,
  action: FloorToolAction,
  result: FloorToolResult,
): Promise<void> {
  if (result.cancelled) return;
  const event = result.lastEvent;
  if (action === "status") {
    const reading = event ?? (result.error ? failureEvent(result.error) : null);
    if (reading) await files.writeSeen(seenFromStatus(reading, files.seen()));
    return;
  }
  if (action === "send" && event?.event === "done") {
    await files.writeSeen(seenFromDone(event, files.seen()));
    await files.markRestart();
    return;
  }
  if (action === "look" && event?.event === "look") {
    await files.writeLook({
      at: new Date().toISOString(),
      ram: event["ram"] ?? null,
      emmc: event["emmc"] ?? null,
      missing: Array.isArray(event["missing_captures"]) ? event["missing_captures"] : [],
      manifest: event["manifest"] ?? null,
    });
    const seen = seenAfterLook(event, files.seen());
    if (seen) await files.writeSeen(seen);
    if (restartAfterLook(event)) await files.markRestart();
    return;
  }
}
