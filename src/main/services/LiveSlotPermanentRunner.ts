// Runner helpers that keep the live slot class small while installing User IR captures and submitting the one
// permanent-capture coordinator through the shared serialized firmware host.

import { PREVIEW_SLOT, contentIdOfSamples } from "../../domain/backend/live/liveSlots";
import { asciiName, fileStem, keepEnd } from "../../domain/backend/library";
import { samplesFromWav, wavFromSamples } from "../../domain/backend/ir";
import type { LiveSessionService } from "../../domain/backend/live";
import type { CaptureAddress, PermanentCaptureRequest, TransferOutcome } from "../../shared/types/floorCapture";
import type { CaptureKind } from "../../shared/types/floorFirmware";
import { firmwareWorkerHost } from "../workers/FirmwareWorkerHost";
import { FirmwareOperationService } from "./floor/FirmwareOperationService";
import { PermanentCaptureService } from "./floor/PermanentCaptureService";
import type { LiveSlotService } from "./LiveSlotService";

const coordinators = new WeakMap<LiveSlotService, PermanentCaptureService>();

/** Installs one already-validated capture into a User IR slot and confirms it with a fresh slot read. */
export function installPermanentSlot(
  slots: LiveSlotService,
  args: {
    address: CaptureAddress;
    kind: CaptureKind;
    name: string;
    data: Uint8Array;
    expectedIdentity?: string;
    ampId?: string;
  },
): { result: "confirmed" | "unchanged" | "refused" | "unknown"; number?: number; detail?: string } {
  if (args.address.storage !== "ir-slot" || args.address.number < 1 || args.address.number >= PREVIEW_SLOT)
    return { result: "refused", detail: "That is not a writable User IR slot." };
  slots.sync();
  const parsed = parsePermanentSlotPayload(args.data);
  if ("result" in parsed) return parsed;
  const { samples, contentId } = parsed;
  const existing = slots.device.contentOf(args.address.number);
  const occupant = slotOccupantResult(existing, args.expectedIdentity, contentId, args.address.number);
  if (occupant) return occupant;
  const label = keepEnd(asciiName(fileStem(args.name)), 31);
  slots.busy = true;
  try {
    slots.installSlot(args.address.number, { name: label, samples, contentId });
  } catch (error) {
    return { result: "unknown", detail: error instanceof Error ? error.message : String(error) };
  } finally {
    slots.busy = false;
  }
  slots.sync();
  slots.applyState();
  return slots.device.contentOf(args.address.number) === contentId
    ? { result: "confirmed", number: args.address.number }
    : { result: "unknown", detail: "The Floor did not show the capture after the slot write." };
}

/** Parses and identifies the WAV before a User IR slot write is attempted. */
function parsePermanentSlotPayload(
  data: Uint8Array,
): { samples: number[]; contentId: string } | { result: "refused"; detail: string } {
  try {
    const samples = samplesFromWav(data);
    return { samples, contentId: contentIdOfSamples(samples) };
  } catch (error) {
    return { result: "refused", detail: error instanceof Error ? error.message : String(error) };
  }
}

/** Rejects a changed/occupied slot or reports the already matching bytes without writing. */
function slotOccupantResult(
  existing: string | undefined,
  expectedIdentity: string | undefined,
  contentId: string,
  number: number,
): { result: "confirmed" | "unchanged" | "refused" | "unknown"; number?: number; detail?: string } | null {
  if (existing !== undefined && expectedIdentity === undefined)
    return { result: "refused", detail: "That User IR slot is already occupied." };
  if (existing !== undefined && existing !== expectedIdentity)
    return { result: "refused", detail: "That User IR slot is no longer the occupant you saw." };
  if (existing === undefined && expectedIdentity !== undefined)
    return { result: "refused", detail: "That User IR slot is no longer occupied." };
  return existing === contentId ? { result: "unchanged", number } : null;
}

/** Runs one permanent intent through the shared coordinator and returns its terminal outcome. */
export async function permanentCaptureAction(
  slots: LiveSlotService,
  request: PermanentCaptureRequest,
): Promise<TransferOutcome> {
  slots.sync();
  slots.applyState();
  return coordinator(slots).execute(request);
}

/** Creates the coordinator lazily over the shared worker host and this session's payload resolver. */
function coordinator(slots: LiveSlotService): PermanentCaptureService {
  const found = coordinators.get(slots);
  if (found) return found;
  const operations = new FirmwareOperationService({
    /** Sends each coordinator step through the worker's one serialized firmware host. */
    send: (request) => firmwareWorkerHost.handle(slots.host as LiveSessionService, request),
  });
  const service = new PermanentCaptureService({
    operations,
    /** Resolves the exact requested version and converts it to the existing WAV payload boundary. */
    payload: async (capture) => {
      const payload = await slots.payloads.payloadFor(capture.captureId, capture.version);
      return { name: payload.name, data: wavFromSamples(payload.samples) };
    },
    /** Provides the current User IR inventory the pure placement rule may allocate from. */
    irSlots: () =>
      [...slots.device.content.entries()]
        .filter(([number]) => number < PREVIEW_SLOT)
        .map(([number, identity]) => ({ number, identity })),
    /** Publishes progress and terminal outcomes without treating progress as a confirmed address. */
    onProgress: (outcome) => slots.host.push({ type: "captureTransfer", outcome }),
  });
  coordinators.set(slots, service);
  return service;
}
