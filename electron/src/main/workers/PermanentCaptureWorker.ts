// Worker-side permanent capture dispatch. It rechecks the connection and capability, then uses only the store
// adapter or the existing User IR installer before reporting a confirmed/unchanged/unknown/refused result.

import { requiredCaptureStorage } from "../../domain/backend/firmware/capturePlacement";
import type {
  CaptureStoreWorkerParams,
  PermanentCaptureWorkerParams,
} from "../../domain/backend/firmware/workerProtocol";
import type { LiveHost } from "../../domain/backend/live/liveTypes";
import type { FirmwareCapabilityState } from "../../shared/types/floorFirmware";
import type { CaptureKind } from "../../shared/types/floorFirmware";
import { CaptureStoreWorkerAdapter } from "../services/floor/CaptureStoreWorkerAdapter";
import type { FirmwareWorkerResponse } from "../../domain/backend/firmware/workerProtocol";
import type { CaptureAddress } from "../../shared/types/floorCapture";
import type { StoreInfo } from "../../domain/backend/firmware/captureStoreProtocol";

/** The existing User IR installer exposed to the worker protocol for captures whose storage is an IR slot. */
export interface PermanentCaptureSlotPort {
  installPermanent(request: {
    address: CaptureAddress;
    kind: CaptureKind;
    name: string;
    data: Uint8Array;
    expectedIdentity?: string;
    ampId?: string;
  }): PermanentSlotResult;
}

/** The installer's result, which must itself have read the slot back. */
interface PermanentSlotResult {
  result: "confirmed" | "unchanged" | "refused" | "unknown";
  number?: number;
  detail?: string;
}

/** Builds the worker response for one validated permanent intent. */
export function permanentCaptureResponse(
  id: number,
  session: LiveHost,
  state: FirmwareCapabilityState,
  params: PermanentCaptureWorkerParams,
  slots: PermanentCaptureSlotPort | null,
): FirmwareWorkerResponse {
  if (state.status !== "current" || state.capabilities.connectionId !== params.request.connectionId)
    return refused(id, "The Floor connection changed before the transfer.");
  const allowed = requiredCaptureStorage(state, params.request.capture.version);
  if (allowed.kind === "blocked")
    return refused(id, allowed.reason ?? "This capture cannot be placed on this firmware.");
  if (allowed.kind !== params.address.storage)
    return refused(id, "That destination is not permitted by the current firmware capabilities.");
  if (allowed.kind === "ir-slot") return installIr(id, params, slots);
  return installStore(id, session, state, params);
}

/** Dispatches the explicit version-region and Full capture-store intents. */
export function versionStoreResponse(
  id: number,
  adapter: CaptureStoreWorkerAdapter,
  params: CaptureStoreWorkerParams,
): FirmwareWorkerResponse {
  if (params.action === "version-delete")
    return writeResponse(
      id,
      adapter.versions.delete({
        mode: "delete",
        kind: params.kind!,
        number: params.number!,
        ampId: params.ampId!,
        expectedIdentity: params.expectedIdentity,
      }),
    );
  return writeResponse(
    id,
    adapter.versions.upload({
      mode: params.action.endsWith("replace") ? "replace" : "upload",
      kind: params.kind!,
      number: params.number!,
      ampId: params.ampId!,
      name: params.name,
      data: params.data,
      ...(params.expectedIdentity ? { expectedIdentity: params.expectedIdentity } : {}),
      ...(params.layout ? { layout: params.layout } : {}),
      ...(params.versionMap ? { versionMap: params.versionMap } : {}),
    }),
  );
}

/** Dispatches one store install/replace/remove through the version-aware or legacy adapter. */
function installStore(
  id: number,
  session: LiveHost,
  state: FirmwareCapabilityState,
  params: PermanentCaptureWorkerParams,
): FirmwareWorkerResponse {
  const channel = session.editor.librarian;
  if (!channel) return refused(id, "The Floor's librarian channel is unavailable.");
  const adapter = new CaptureStoreWorkerAdapter(channel);
  if (state.status !== "current") return refused(id, "The Floor must be identified again.");
  const region = state.capabilities.captureStore.versionRegion === true;
  if (region) return versionPermanentStoreResponse(id, adapter, params);
  return legacyStoreResponse(id, adapter, params);
}

/** Uses the version-region codec for one number/version/amplifier transaction. */
function versionPermanentStoreResponse(
  id: number,
  adapter: CaptureStoreWorkerAdapter,
  params: PermanentCaptureWorkerParams,
): FirmwareWorkerResponse {
  const request = params.request;
  const address = params.address;
  const ampId = request.capture.ampId;
  if (!ampId) return refused(id, "The version operation needs an amplifier identity.");
  if (request.mode === "remove")
    return writeResponse(
      id,
      adapter.versions.delete({
        mode: "delete",
        kind: request.capture.version,
        number: address.number,
        ampId,
        expectedIdentity: request.expectedIdentity,
      }),
    );
  if (!params.data || !params.name) return refused(id, "The capture data is incomplete.");
  const info = adapter.versions.info();
  if (!info.ok) return refused(id, info.reason);
  return writeResponse(id, adapter.versions.upload(versionUploadParams(params, info.value, ampId)));
}

/** Builds the explicit version upload from the current store answer without widening its key set. */
function versionUploadParams(params: PermanentCaptureWorkerParams, info: StoreInfo, ampId: string) {
  const request = params.request;
  return {
    mode: request.mode === "replace" ? ("replace" as const) : ("upload" as const),
    kind: request.capture.version,
    number: params.address.number,
    ampId,
    name: params.name ?? "",
    data: params.data ?? new Uint8Array(),
    ...(request.expectedIdentity ? { expectedIdentity: request.expectedIdentity } : {}),
    ...(info.layout ? { layout: info.layout } : {}),
    ...(info.versionMap ? { versionMap: info.versionMap } : {}),
  };
}

/** Uses the older one-version-per-number store actions after rechecking the occupant. */
function legacyStoreResponse(
  id: number,
  adapter: CaptureStoreWorkerAdapter,
  params: PermanentCaptureWorkerParams,
): FirmwareWorkerResponse {
  const request = params.request;
  const address = params.address;
  const listed = adapter.list("permanent-check");
  if (!listed.ok) return refused(id, listed.reason);
  const occupant = listed.value.entries.find((entry) => entry.number === address.number);
  if (request.mode === "remove") {
    if (!occupant || occupant.identity !== request.expectedIdentity || occupant.kind !== request.capture.version)
      return refused(id, "The capture at that number is no longer the occupant you saw.");
    return writeResponse(id, adapter.delete(address.number, request.expectedIdentity));
  }
  if (!params.data || !params.name) return refused(id, "The capture data is incomplete.");
  if (request.mode === "replace" && (!occupant || occupant.identity !== request.expectedIdentity))
    return refused(id, "The capture at that number is no longer the occupant you saw.");
  if (request.mode === "install" && occupant) return refused(id, "That capture-store number is already occupied.");
  const info = adapter.info();
  if (!info.ok) return refused(id, info.reason);
  return writeResponse(id, adapter.upload(legacyUploadParams(params, info.value)));
}

/** Builds the legacy single-version upload after its fresh occupant and Full-layout checks. */
function legacyUploadParams(params: PermanentCaptureWorkerParams, info: StoreInfo) {
  const request = params.request;
  return {
    action: request.mode === "replace" ? ("replace" as const) : ("upload" as const),
    kind: request.capture.version,
    number: params.address.number,
    name: params.name ?? "",
    data: params.data ?? new Uint8Array(),
    ...(request.expectedIdentity ? { expectedIdentity: request.expectedIdentity } : {}),
    ...(request.capture.version === "full" && info.layout && info.versionMap
      ? { layout: info.layout, versionMap: info.versionMap }
      : {}),
  };
}

/** Gives the User IR slot path to the existing installer and never claims success without its read-back. */
function installIr(
  id: number,
  params: PermanentCaptureWorkerParams,
  slots: PermanentCaptureSlotPort | null,
): FirmwareWorkerResponse {
  if (!slots) return refused(id, "The User IR installer is not available in this worker.");
  if (params.request.mode === "remove") return refused(id, "Removing a User IR slot is not a version transfer.");
  if (!params.name || !params.data) return refused(id, "The capture data is incomplete.");
  const result = slots.installPermanent({
    address: params.address,
    kind: params.request.capture.version,
    name: params.name,
    data: params.data,
    ...(params.request.expectedIdentity ? { expectedIdentity: params.request.expectedIdentity } : {}),
    ...(params.request.capture.ampId ? { ampId: params.request.capture.ampId } : {}),
  });
  return {
    id,
    ok: true,
    result: result.result,
    value: { address: { storage: "ir-slot", number: result.number ?? params.address.number } },
    ...(result.detail ? { detail: result.detail } : {}),
  };
}

/** Converts one adapter write into the worker's bounded result vocabulary. */
function writeResponse(
  id: number,
  write:
    { ok: true; number: number; unchanged?: boolean } | { ok: false; outcome: "refused" | "unknown"; reason: string },
): FirmwareWorkerResponse {
  if (!write.ok) return { id, ok: true, result: write.outcome, detail: write.reason };
  return {
    id,
    ok: true,
    result: write.unchanged ? "unchanged" : "confirmed",
    value: write.number,
  };
}

/** A typed refusal from the permanent worker path. */
function refused(id: number, detail: string): FirmwareWorkerResponse {
  return { id, ok: true, result: "refused", detail };
}
