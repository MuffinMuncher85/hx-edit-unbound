// Main-owned temporary capture previews. Store-capable firmware gets a free temporary store number; the preview is
// removed only by this service, and no store preview ever falls back to a User IR slot.

import { previewName } from "../../../domain/backend/live/liveSlots";
import type { CaptureKind } from "../../../shared/types/floorFirmware";
import type { CaptureStoreWorkerAdapter, CaptureStoreWriteResult } from "./CaptureStoreWorkerAdapter";

export type CapturePreviewStore = Pick<CaptureStoreWorkerAdapter, "list" | "upload" | "delete">;

export interface CapturePreviewRequest {
  name: string;
  kind: CaptureKind;
  data: Uint8Array;
}

export type CapturePreviewStart =
  { ok: true; number: number } | { ok: false; outcome: "refused" | "unknown"; reason: string };

/** Allocates, uploads and cleans up the temporary capture-store location for an audition. */
export class CapturePreviewService {
  constructor(private readonly store: CapturePreviewStore | null) {}

  /** Reserves the lowest free store number and uploads this preview under its prefixed name. */
  start(connectionId: string, request: CapturePreviewRequest): CapturePreviewStart {
    if (!this.store) return refused("The Floor's librarian channel is unavailable.");
    const listed = this.store.list(connectionId);
    if (!listed.ok) return refused(listed.reason);
    const number = lowestFreeNumber(listed.value.entries);
    if (number === null) return refused("No free capture-store number is available for a preview.");
    const uploaded = this.store.upload({
      action: "preview",
      kind: request.kind,
      number,
      name: previewName(request.name),
      data: request.data,
    });
    return uploaded.ok ? { ok: true, number: uploaded.number } : outcome(uploaded);
  }

  /** Removes the numbered temporary entry after the block was restored. */
  end(number: number): { ok: true } | { ok: false; reason: string } {
    if (!this.store) return { ok: false, reason: "The Floor's librarian channel is unavailable." };
    const removed = this.store.delete(number);
    return removed.ok ? { ok: true } : { ok: false, reason: removed.reason };
  }
}

/** Finds the lowest unused number in the valid 1..128 store range. */
function lowestFreeNumber(entries: readonly { number: number }[]): number | null {
  for (let number = 1; number <= 128; number += 1) {
    if (!entries.some((entry) => entry.number === number)) return number;
  }
  return null;
}

/** Turns an adapter refusal into the preview service's result. */
function refused(reason: string): CapturePreviewStart {
  return { ok: false, outcome: "refused", reason };
}

/** Preserves an unknown upload outcome instead of calling it a clean refusal. */
function outcome(written: CaptureStoreWriteResult): CapturePreviewStart {
  return written.ok
    ? { ok: false, outcome: "refused", reason: "The Floor did not confirm the temporary preview." }
    : { ok: false, outcome: written.outcome, reason: written.reason };
}
