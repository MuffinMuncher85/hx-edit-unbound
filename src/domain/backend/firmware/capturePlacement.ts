// One placement decision for every capture surface. Historical capabilities cannot select storage, and a
// store-capable firmware never silently falls back to a User IR slot for a kind its store accepts.

import type {
  CaptureAddress,
  CapturePlacement,
  CaptureStoreInfo,
  CaptureVersionRef,
  PermanentCaptureRequest,
  StoreEntry,
  StoreList,
} from "../../../shared/types/floorCapture";
import type { CaptureKind, FirmwareCapabilityState } from "../../../shared/types/floorFirmware";
import type { DeviceOperationTarget } from "../../../shared/types/firmwareOperation";

/** Facts a permanent placement reads from the current connection and inventory. */
export interface PermanentCapturePlanFacts {
  state: FirmwareCapabilityState;
  capture: CaptureVersionRef;
  mode: PermanentCaptureRequest["mode"];
  connectionId?: string;
  chosenAddress?: CaptureAddress;
  expectedIdentity?: string;
  info?: CaptureStoreInfo;
  inventory?: StoreList;
  irSlots?: readonly { number: number; identity: string }[];
}

/** One permitted install/replace/remove, an already matching state, or a refusal. */
export type PermanentCapturePlan =
  | { kind: "install"; address: CaptureAddress }
  | { kind: "replace"; address: CaptureAddress; expectedIdentity: string }
  | { kind: "remove"; address: CaptureAddress; expectedIdentity: string }
  | { kind: "unchanged"; address: CaptureAddress; reason: string }
  | { kind: "refused"; reason: string };

/** Builds the narrow operation observation for one permanent capture request. */
export function permanentCaptureTarget(request: PermanentCaptureRequest): DeviceOperationTarget {
  return {
    captureId: request.capture.captureId,
    kind: request.capture.version,
    contentIdentity: request.capture.contentIdentity,
    connectionId: request.connectionId,
    storage: request.chosenAddress?.storage,
    number: request.chosenAddress?.number,
    ...(request.capture.ampId ? { ampId: request.capture.ampId } : {}),
    ...(request.targetBlock ? { targetBlock: request.targetBlock } : {}),
    ...(request.auditionId ? { auditionId: request.auditionId } : {}),
  };
}

/** Returns whether the firmware lists a block that can play this capture kind. */
function blockSupportsCapture(state: FirmwareCapabilityState, kind: CaptureKind): boolean {
  if (state.status !== "current") return false;
  const blocks = state.capabilities.namBlocks.map((block) => block.symbol);
  if (kind === "full") return blocks.includes("HD2_AmpNAMA2Full");
  if (kind === "pedal") return blocks.includes("HD2_AmpNAMPedal");
  if (kind === "light14") return blocks.includes("HD2_AmpNAMLite14");
  if (kind === "light16") return blocks.includes("HD2_AmpNAMLite16");
  return blocks.includes("HD2_AmpNAMLite");
}

/** Selects the only permitted storage type, or explains why no placement is currently safe. */
export function requiredCaptureStorage(
  state: FirmwareCapabilityState,
  kind: CaptureKind,
): { kind: "store" | "ir-slot" | "blocked"; reason?: string } {
  if (state.status !== "current") {
    return {
      kind: "blocked",
      reason: state.status === "historical" ? "The Floor must be identified again." : state.reason,
    };
  }
  if (!blockSupportsCapture(state, kind))
    return { kind: "blocked", reason: "This firmware has no NAM block for that version." };
  const store = state.capabilities.captureStore;
  if (store.mode === "none") return { kind: "ir-slot" };
  if (storeSupports(store, kind)) return { kind: "store" };
  if (store.mode === "full-only") return { kind: "ir-slot" };
  return { kind: "blocked", reason: "This firmware does not keep that capture kind in its store." };
}

/** Reads the kind list without importing a second placement implementation into the renderer. */
function storeSupports(store: { kinds: readonly string[] }, kind: CaptureKind): boolean {
  return store.kinds.includes(kind);
}

/** Builds a placement only for a verified location belonging to the current connection. */
export function confirmedPlacement(
  state: FirmwareCapabilityState,
  kind: CaptureKind,
  location: { storage: "store" | "ir-slot"; number: number },
  confirmedGeneration?: string,
): CapturePlacement {
  const allowed = requiredCaptureStorage(state, kind);
  if (allowed.kind === "blocked")
    return { kind: "blocked", reason: allowed.reason ?? "This capture cannot be placed." };
  if (!confirmedGeneration || state.status !== "current" || confirmedGeneration !== state.capabilities.connectionId) {
    return { kind: "blocked", reason: "The Floor location has not been confirmed on this connection." };
  }
  if (allowed.kind !== location.storage) {
    return {
      kind: "blocked",
      reason: `This firmware requires the ${allowed.kind === "store" ? "capture store" : "User IR slot"} for that version.`,
    };
  }
  if (!Number.isInteger(location.number) || location.number < 1 || location.number > 128) {
    return { kind: "blocked", reason: "The Floor location number is invalid." };
  }
  return location.storage === "store"
    ? { kind: "store", number: location.number }
    : { kind: "ir-slot", number: location.number };
}

/** Returns a player-facing refusal for a placement decision that cannot be executed safely. */
function refused(reason: string): PermanentCapturePlan {
  return { kind: "refused", reason };
}

/** Checks whether a store entry reports the same content as a capture reference. */
function sameContent(capture: CaptureVersionRef, entry: StoreEntry): boolean {
  return capture.contentIdentity === entry.identity || capture.contentIdentity.startsWith(entry.identity);
}

/** Returns the version an entry represents, retaining the older `kind` field for older firmware. */
function entryVersion(entry: StoreEntry): CaptureKind {
  return entry.version ?? entry.kind;
}

/** Checks that a current store answer and its inventory belong to the same connection. */
function usableStore(
  facts: PermanentCapturePlanFacts,
): { entries: readonly StoreEntry[]; info: CaptureStoreInfo } | PermanentCapturePlan {
  if (facts.state.status !== "current") return refused("The Floor must be identified again.");
  const state = facts.state;
  const info = facts.info;
  const inventory = facts.inventory;
  if (!info || info.format === null || !info.mounted)
    return refused("The Floor's capture-store information could not be read.");
  if (!inventory || inventory.complete === false || inventory.connectionId !== state.capabilities.connectionId)
    return refused("The Floor's capture list could not be confirmed for this connection.");
  if (facts.connectionId !== undefined && facts.connectionId !== state.capabilities.connectionId)
    return refused("The Floor connection changed before the transfer.");
  if (state.capabilities.captureStore.versionRegion && !info.versionRegion?.mounted)
    return refused("The Floor's capture-version region is not mounted.");
  if (facts.capture.version === "full" && (!info.layout || !info.versionMap))
    return refused("The Floor did not provide the current Full-capture layout.");
  return { entries: inventory.entries, info };
}

/** Allocates the lowest unused store number, or returns undefined when the store is full. */
function freeStoreNumber(entries: readonly StoreEntry[], slots: number): number | undefined {
  for (let number = 1; number <= Math.min(slots, 128); number += 1)
    if (!entries.some((entry) => entry.number === number)) return number;
  return undefined;
}

/** Finds the shared number for an amplifier's Lite versions, refusing a conflicting version. */
function sharedStoreNumber(
  facts: PermanentCapturePlanFacts,
  entries: readonly StoreEntry[],
  info: CaptureStoreInfo,
): number | PermanentCapturePlan {
  const capture = facts.capture;
  for (let number = 1; number <= Math.min(info.slots, 128); number += 1) {
    const atNumber = entries.filter((entry) => entry.number === number);
    if (!atNumber.length || atNumber.some((entry) => entryVersion(entry) === "full")) continue;
    if (atNumber.some((entry) => entry.ampId !== undefined && entry.ampId !== capture.ampId)) continue;
    if (atNumber.some((entry) => entryVersion(entry) === capture.version))
      return refused("That version already exists under this amplifier.");
    return number;
  }
  return freeStoreNumber(entries, info.slots) ?? refused("No free capture-store number remains.");
}

/** Plans a store install using the current firmware's number and version rules. */
function storeInstall(facts: PermanentCapturePlanFacts): PermanentCapturePlan {
  const store = usableStore(facts);
  if ("kind" in store) return store;
  const capture = facts.capture;
  const duplicate = store.entries.find(
    (entry) =>
      entryVersion(entry) === capture.version &&
      sameContent(capture, entry) &&
      (entry.ampId === undefined || entry.ampId === capture.ampId),
  );
  if (duplicate)
    return {
      kind: "unchanged",
      address: { storage: "store", number: duplicate.number },
      reason: "That capture is already in the capture store.",
    };
  if (facts.state.status !== "current") return refused("The Floor must be identified again.");
  const region = facts.state.capabilities.captureStore.versionRegion === true;
  let number: number | undefined;
  if (region) {
    if (!capture.ampId) return refused("This capture has no amplifier identity for a version-region transfer.");
    const shared = capture.version === "full" ? undefined : sharedStoreNumber(facts, store.entries, store.info);
    if (shared && typeof shared === "object") return shared;
    number = shared ?? freeStoreNumber(store.entries, store.info.slots);
  } else number = freeStoreNumber(store.entries, store.info.slots);
  return number === undefined
    ? refused("No free capture-store number remains.")
    : { kind: "install", address: { storage: "store", number } };
}

/** Plans an install into the existing User IR-slot workflow. */
function irInstall(facts: PermanentCapturePlanFacts): PermanentCapturePlan {
  const slots = facts.irSlots ?? [];
  const duplicate = slots.find((slot) => slot.identity === facts.capture.contentIdentity);
  if (duplicate)
    return {
      kind: "unchanged",
      address: { storage: "ir-slot", number: duplicate.number },
      reason: "That capture is already in a User IR slot.",
    };
  for (let number = 1; number < 128; number += 1)
    if (!slots.some((slot) => slot.number === number))
      return { kind: "install", address: { storage: "ir-slot", number } };
  return refused("All 127 User IR slots are full.");
}

/** Validates an explicit address and its observed occupant before a replace or remove. */
function explicitTarget(
  facts: PermanentCapturePlanFacts,
  storage: CaptureAddress["storage"],
): { address: CaptureAddress; expectedIdentity: string } | PermanentCapturePlan {
  const address = facts.chosenAddress;
  const expectedIdentity = facts.expectedIdentity;
  if (!address || !expectedIdentity)
    return refused("Replacing or removing a capture needs its observed address and occupant.");
  if (address.storage !== storage)
    return refused("That destination is not the storage this firmware requires for the capture.");
  if (!Number.isInteger(address.number) || address.number < 1 || address.number > 128)
    return refused("The Floor destination number is invalid.");
  return { address, expectedIdentity };
}

/** Plans a store replace/remove after checking the named occupant on the current connection. */
function storeExplicit(facts: PermanentCapturePlanFacts): PermanentCapturePlan {
  const store = usableStore(facts);
  if ("kind" in store) return store;
  const target = explicitTarget(facts, "store");
  if ("kind" in target) return target;
  const atNumber = store.entries.filter((entry) => entry.number === target.address.number);
  const candidate = atNumber.find((entry) => entry.identity === target.expectedIdentity);
  if (!candidate) return refused("The capture at that number is no longer the occupant you saw.");
  if (entryVersion(candidate) !== facts.capture.version)
    return refused("That occupant is a different capture version.");
  if (facts.state.status !== "current") return refused("The Floor must be identified again.");
  const region = facts.state.capabilities.captureStore.versionRegion === true;
  if (region) {
    if (!facts.capture.ampId) return refused("This capture has no amplifier identity for a version-region transfer.");
    if (candidate.place === 0) return refused("A version operation cannot replace the base capture.");
    if (candidate.ampId !== facts.capture.ampId) return refused("That capture belongs to another amplifier.");
    if (facts.capture.version === "full" && atNumber.some((entry) => entry !== candidate))
      return refused("A Full capture must keep its own number.");
  }
  if (facts.mode === "remove") {
    if (facts.capture.version === "full" && region && atNumber.some((entry) => entry !== candidate))
      return refused("A Full capture must keep its own number.");
    return { kind: "remove", ...target };
  }
  if (sameContent(facts.capture, candidate))
    return { kind: "unchanged", address: target.address, reason: "That version already contains those bytes." };
  return { kind: "replace", ...target };
}

/** Plans an explicit User IR-slot replace/remove after checking its observed occupant. */
function irExplicit(facts: PermanentCapturePlanFacts): PermanentCapturePlan {
  const target = explicitTarget(facts, "ir-slot");
  if ("kind" in target) return target;
  const found = (facts.irSlots ?? []).find((slot) => slot.number === target.address.number);
  if (!found || found.identity !== target.expectedIdentity)
    return refused("The capture in that User IR slot is no longer the occupant you saw.");
  if (facts.mode === "remove") return { kind: "remove", ...target };
  if (found.identity === facts.capture.contentIdentity)
    return { kind: "unchanged", address: target.address, reason: "That version already contains those bytes." };
  return { kind: "replace", ...target };
}

/** Applies the capability matrix and current inventory to one permanent capture intent. */
export function planPermanentCapture(facts: PermanentCapturePlanFacts): PermanentCapturePlan {
  if (facts.state.status !== "current") return refused("The Floor must be identified again.");
  const allowed = requiredCaptureStorage(facts.state, facts.capture.version);
  if (allowed.kind === "blocked") return refused(allowed.reason ?? "This capture cannot be placed on this firmware.");
  if (facts.mode === "install") {
    if (facts.chosenAddress || facts.expectedIdentity)
      return refused("An install cannot choose an existing destination or occupant.");
    return allowed.kind === "store" ? storeInstall(facts) : irInstall(facts);
  }
  return allowed.kind === "store" ? storeExplicit(facts) : irExplicit(facts);
}
