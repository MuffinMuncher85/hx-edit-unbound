// The Library page's capture-version actions: default, remove, use on a block and remove from the Floor.

import type { ServerMessage } from "../../shared/protocol/messages";
import type { CatalogEntry } from "../../domain/backend/library";
import type { SessionBlock } from "../../domain/backend/session/types";
import type { LiveSlotService } from "./LiveSlotService";
import { blockSlots, captureIdentity, errorText, numberSlots, versionChoice } from "./LiveSlotActionSupport";
import { clearSlots } from "./LiveSlotClearActions";
import { captureKindForVersionKey } from "./floor/FirmwareBlockService";

interface VersionTarget {
  identity: string;
  key: string;
  entry: CatalogEntry;
}

/** Resolves the version. */
function resolveVersion(
  slots: LiveSlotService,
  identityValue: unknown,
  keyValue: unknown,
): VersionTarget | { messages: ServerMessage[] } {
  const identity = captureIdentity(slots, identityValue);
  if (!identity) return { messages: slots.notice("That capture is not in the NAM library.") };
  const key = versionChoice(keyValue);
  if (!key) return { messages: slots.notice("Unknown capture version.") };
  return { identity, key, entry: slots.entry(identity) ?? {} };
}

/** Implements the `versionPlaces` helper in the live slot version actions module. */
function versionPlaces(slots: LiveSlotService, target: VersionTarget): number[] {
  if (target.key === "original") return numberSlots(target.entry.irSlots);
  return slots.payloads.versionSlots(target.identity, target.key, slots.device.content);
}

/** Implements the `versionDefaultAction` helper in the live slot version actions module. */
export function versionDefaultAction(
  slots: LiveSlotService,
  identityValue: unknown,
  keyValue: unknown,
): ServerMessage[] {
  const identity = captureIdentity(slots, identityValue);
  if (!identity) return slots.notice("That capture is not in the NAM library.");
  const key = keyValue === undefined || keyValue === null || keyValue === "" ? "original" : versionChoice(keyValue);
  if (!key) return slots.notice("Unknown capture version.");
  try {
    slots.library.repository.setDefault(identity, key);
  } catch (error) {
    return slots.notice(errorText(error));
  }
  slots.applyState();
  return [...slots.libraryMessages(), ...slots.sessionStatus()];
}

/** Implements the `versionRemoveAction` helper in the live slot version actions module. */
export function versionRemoveAction(
  slots: LiveSlotService,
  identityValue: unknown,
  keyValue: unknown,
): ServerMessage[] {
  const identity = captureIdentity(slots, identityValue);
  if (!identity) return slots.notice("That capture is not in the NAM library.");
  const key = versionChoice(keyValue);
  if (!key || key === "original") return slots.notice("Unknown capture version.");
  try {
    slots.library.repository.removeVersion(identity, key);
  } catch (error) {
    return slots.notice(errorText(error));
  }
  slots.applyState();
  return [...slots.libraryMessages(), ...slots.stateMessage(), ...slots.sessionStatus()];
}

/** Provides the React hook state and behavior for version action. */
export async function useVersionAction(
  slots: LiveSlotService,
  identityValue: unknown,
  keyValue: unknown,
  target?: number,
): Promise<ServerMessage[]> {
  const block = slots.selectedBlock();
  if (!block) return slots.notice("Select a NAM block in the chain first.");
  const resolved = resolveVersion(slots, identityValue, keyValue);
  if ("messages" in resolved) return resolved.messages;
  const kind = captureKindForVersionKey(resolved.key);
  const application = kind ? slots.captureBlock(kind) : null;
  if (!application?.ok) return slots.notice(application?.reason ?? "Unknown capture version.");
  const places = versionPlaces(slots, resolved);
  const place = places.length ? places[0] : (target ?? slots.freeSlots()[0]);
  if (place === undefined) {
    slots.pending = { kind: "version", identity: resolved.identity, key: resolved.key };
    return slots.sessionStatus();
  }
  return installVersion(slots, block, resolved, places, place, application.symbol);
}

/** Installs the version. */
async function installVersion(
  slots: LiveSlotService,
  block: SessionBlock,
  target: VersionTarget,
  places: number[],
  place: number,
  symbol: string,
): Promise<ServerMessage[]> {
  let result: ServerMessage[] = [];
  slots.busy = true;
  try {
    if (places.length) {
      result = slots.putCapture(block, place, symbol);
    } else {
      const payload = await slots.payloads.payloadFor(
        target.identity,
        target.key === "original" ? undefined : target.key,
      );
      result = await slots.installPut(place, payload, () => slots.putCapture(block, place, symbol));
    }
  } catch (error) {
    return slots.failure(errorText(error));
  } finally {
    slots.busy = false;
  }
  slots.pending = null;
  slots.sync();
  slots.applyState();
  return [...result, ...slots.stateMessage(), ...slots.libraryMessages(), ...slots.sessionStatus()];
}

/** Implements the `floorRemoveAction` helper in the live slot version actions module. */
export function floorRemoveAction(slots: LiveSlotService, identityValue: unknown, keyValue: unknown): ServerMessage[] {
  const resolved = resolveVersion(slots, identityValue, keyValue);
  if ("messages" in resolved) return resolved.messages;
  const places = versionPlaces(slots, resolved);
  if (!places.length) return slots.notice("That version is not on the Floor.");
  const used = blockSlots(slots.host.state);
  if (places.some((slot) => used.has(slot))) return slots.notice("The loaded preset still uses that version.");
  return clearSlots(slots, places);
}
