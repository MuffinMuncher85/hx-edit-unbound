// TONE3000 Save/Replace commits use the one permanent-capture coordinator. This helper freezes the preview's
// destination separately, checks the chosen block/preset context, and cleans only the preview after success.

import { requiredCaptureStorage } from "../../domain/backend/firmware/capturePlacement";
import { PREVIEW_SLOT } from "../../domain/backend/live/liveSlots";
import { isRecord } from "../../domain/backend/catalog/catalogRecord";
import type { ServerMessage } from "../../shared/protocol/messages";
import type { CaptureAddress, PresetContext } from "../../shared/types/floorCapture";
import type { ToneAudition } from "../../shared/types/tone3000";
import { capabilitiesForEditor } from "./floor/FirmwareBlockService";
import { permanentOutcomeMessages, permanentRequest } from "./LiveSlotPermanent";
import type { LiveSlotService } from "./LiveSlotService";

/** Returns the preset/revision/load context in which the audition is currently owned. */
export function tonePresetContext(slots: LiveSlotService): PresetContext {
  const preset = slots.host.state.preset;
  return {
    presetId: `${preset.setlist}:${preset.number}`,
    revision: String(slots.host.syncRevision ?? 0),
    loadContext: slots.host.syncEpoch ?? "live",
  };
}

/** Returns the separate temporary destination owned by the active preview. */
export function tonePreviewAddress(slots: LiveSlotService): CaptureAddress | null {
  const preview = slots.preview;
  if (!preview) return null;
  return preview.store
    ? { storage: "store", number: preview.store.number }
    : { storage: "ir-slot", number: PREVIEW_SLOT };
}

/** Checks that the target block, selection and preset context still match the frozen audition. */
export function toneContextCurrent(slots: LiveSlotService, audition: ToneAudition): boolean {
  const state = slots.host.state;
  const selected = state.selected;
  if (!selected || selected.dsp !== audition.targetBlock.dsp || selected.id !== audition.targetBlock.id) return false;
  if (!state.blocks.some((block) => block.dsp === audition.targetBlock.dsp && block.id === audition.targetBlock.id))
    return false;
  const current = tonePresetContext(slots);
  return (
    current.presetId === audition.presetContext.presetId &&
    current.revision === audition.presetContext.revision &&
    current.loadContext === audition.presetContext.loadContext
  );
}

/** Lists occupied, compatible replacements from the current firmware's permitted storage only. */
export function toneReplaceCandidates(
  slots: LiveSlotService,
  audition: ToneAudition | null,
): Array<[number, string, "store" | "ir-slot", string]> {
  if (!audition) return [];
  const state = capabilitiesForEditor(slots.host.editor, slots.host.syncEpoch ?? "live");
  if (state.status !== "current") return [];
  const allowed = requiredCaptureStorage(state, audition.capture.version);
  if (allowed.kind === "ir-slot")
    return [...slots.device.names.entries()]
      .filter(([number]) => number < PREVIEW_SLOT)
      .map(([number, name]) => [number, name, "ir-slot", slots.device.contentOf(number) ?? ""]);
  if (allowed.kind !== "store" || !slots.storeAdapter()) return [];
  const list = slots
    .storeAdapter()!
    .list(state.capabilities.connectionId, state.capabilities.captureStore.versionRegion === true);
  if (!list.ok) return [];
  return list.value.entries
    .filter(
      (entry) =>
        !entry.damaged &&
        (entry.version ?? entry.kind) === audition.capture.version &&
        (!state.capabilities.captureStore.versionRegion || entry.ampId === audition.capture.ampId),
    )
    .map((entry) => [entry.number, entry.name, "store", entry.identity]);
}

/** Runs the frozen audition's Save or explicit Replace and cleans the preview only after verified placement. */
export async function commitToneAudition(
  slots: LiveSlotService,
  audition: ToneAudition,
  mode: "save" | "replace",
  value: unknown,
): Promise<ServerMessage[]> {
  if (!toneContextCurrent(slots, audition))
    return slots.notice("The selected block or preset changed; preview the tone again before saving.");
  const chosen = mode === "replace" ? replaceTarget(value) : null;
  if (mode === "replace" && !chosen) return slots.notice("Choose the occupied destination to replace.");
  const request = permanentRequest(slots, "tone", audition.capture, mode === "replace" ? "replace" : "install", {
    targetBlock: audition.targetBlock,
    presetContext: audition.presetContext,
    auditionId: audition.auditionId,
    ...(chosen ? chosen : {}),
  });
  const outcome = await slots.permanentCapture(request);
  const terminal = permanentOutcomeMessages(slots, outcome, audition.profile.name || "TONE3000 capture");
  if ((outcome.state !== "confirmed" && outcome.state !== "unchanged") || !outcome.address) return terminal;
  return placeAndCleanPreview(slots, audition, outcome, terminal);
}

/** Parses one UI replace choice without inventing a storage or expected occupant. */
function replaceTarget(value: unknown): { chosenAddress: CaptureAddress; expectedIdentity: string } | null {
  if (!isRecord(value) || (value.storage !== "store" && value.storage !== "ir-slot")) return null;
  if (typeof value.slot !== "number" || !Number.isInteger(value.slot) || value.slot < 1 || value.slot > 128)
    return null;
  if (typeof value.identity !== "string" || !value.identity) return null;
  return {
    chosenAddress: { storage: value.storage, number: value.slot },
    expectedIdentity: value.identity,
  };
}

/** Places the confirmed permanent address on the audition block, then ends only the temporary preview. */
function placeAndCleanPreview(
  slots: LiveSlotService,
  audition: ToneAudition,
  outcome: { address?: CaptureAddress; state: string },
  terminal: ServerMessage[],
): ServerMessage[] {
  const block = slots.host.state.blocks.find(
    (entry) => entry.dsp === audition.targetBlock.dsp && entry.id === audition.targetBlock.id,
  );
  if (!block) return [...terminal, ...slots.notice("The selected block disappeared; the permanent capture remains.")];
  const application = slots.captureBlock(audition.capture.version);
  if (!application.ok) return [...terminal, ...slots.notice(application.reason)];
  const placed = slots.putCapture(block, outcome.address!.number, application.symbol);
  if (placed[0]?.type === "notice")
    return [...terminal, ...slots.notice("The capture is saved, but it could not be put on that block."), ...placed];
  const cleaned = slots.endPreview(true);
  slots.applyState();
  return [
    ...terminal,
    ...placed,
    ...cleaned,
    ...slots.stateMessage(),
    ...slots.libraryMessages(),
    ...slots.sessionStatus(),
  ];
}
