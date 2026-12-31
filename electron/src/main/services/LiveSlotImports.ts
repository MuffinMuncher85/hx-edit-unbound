// Dropped captures and WAV impulse responses: keep the file in the NAM library and put it in the lowest free
// User IR slot, or report the missing prerequisite before anything is written to the Floor.

import { basename } from "node:path";

import type { ServerMessage } from "../../shared/protocol/messages";
import { contentIdOfSamples } from "../../domain/backend/live/liveSlots";
import { asciiName, checkNam, fileStem, keepEnd } from "../../domain/backend/library";
import { samplesFromWav } from "../../domain/backend/ir";
import type { LiveSlotService } from "./LiveSlotService";
import { captureVersionReference, permanentOutcomeMessages, permanentRequest } from "./LiveSlotPermanent";

/** Returns the error text. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Imports the capture action. */
export async function importCaptureAction(
  slots: LiveSlotService,
  data: Uint8Array,
  filename: string,
): Promise<ServerMessage[]> {
  const name = basename(filename || "capture.nam");
  if (!name.toLowerCase().endsWith(".nam") || data.length === 0) {
    return slots.notice("Choose a valid .nam file.");
  }
  try {
    checkNam(data);
  } catch (error) {
    return slots.notice(`NAM file refused: ${errorText(error)}`);
  }
  if (!slots.synced) {
    slots.sync();
    slots.applyState();
  }
  let identity: string;
  try {
    identity = slots.library.repository.addData(data, name, { source: "file" }).identity;
  } catch (error) {
    return slots.notice(errorText(error));
  }
  const messages = slots.library.messages();
  const entry = slots.entry(identity) ?? {};
  const label = String(entry.name || name);
  return [...messages, ...(await installCapture(slots, identity, label, name))];
}

/** Installs the capture through the shared permanent-capture coordinator. */
async function installCapture(
  slots: LiveSlotService,
  identity: string,
  label: string,
  sourceName: string,
): Promise<ServerMessage[]> {
  slots.busy = true;
  try {
    const capture = await captureVersionReference(slots, identity, "original");
    const outcome = await slots.permanentCapture(permanentRequest(slots, "drop", capture));
    slots.sync();
    slots.applyState();
    return [
      ...permanentOutcomeMessages(slots, outcome, label, true, { name: sourceName, drawer: "captures" }),
      ...slots.stateMessage(),
      ...slots.libraryMessages(),
    ];
  } catch (error) {
    return slots.failure(`${sourceName} could not be put on the Floor: ${errorText(error)}`);
  } finally {
    slots.busy = false;
  }
}

/** Imports the IR action. */
export function importIrAction(slots: LiveSlotService, data: Uint8Array, filename: string): ServerMessage[] {
  const name = basename(filename || "impulse.wav");
  if (!name.toLowerCase().endsWith(".wav") || data.length === 0) {
    return slots.notice("Choose a valid .wav impulse response.");
  }
  let samples: number[];
  let contentId: string;
  try {
    samples = samplesFromWav(data);
    contentId = contentIdOfSamples(samples);
  } catch (error) {
    return slots.notice(`${name} is not a usable IR WAV: ${errorText(error)}`);
  }
  if (!slots.synced) {
    slots.sync();
    slots.applyState();
  }
  return installIr(slots, { name, samples, contentId });
}

/** Installs the IR. */
function installIr(
  slots: LiveSlotService,
  ir: { name: string; samples: number[]; contentId: string },
): ServerMessage[] {
  const duplicate = [...slots.device.content.entries()].find(([slot, found]) => slot < 128 && found === ir.contentId);
  if (duplicate) return slots.notice(`${ir.name} is already in User IR slot ${duplicate[0]}.`);
  const free = slots.freeSlots();
  if (!free.length)
    return slots.notice(`${ir.name}: all 127 User IR slots are full. Clear a slot in the Library first.`);
  const slot = free[0]!;
  const label = keepEnd(asciiName(fileStem(ir.name)), 31);
  slots.busy = true;
  try {
    slots.installSlot(slot, { name: label, samples: ir.samples, contentId: ir.contentId });
  } catch (error) {
    return slots.failure(`${ir.name} could not be put on the Floor: ${errorText(error)}`);
  } finally {
    slots.busy = false;
  }
  slots.sync();
  slots.applyState();
  return [
    ...slots.stateMessage(),
    ...slots.libraryMessages(),
    ...slots.notice(`${ir.name} is now in User IR slot ${slot}.`),
  ];
}
