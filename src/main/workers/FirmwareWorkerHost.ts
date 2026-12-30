// Worker-side entry for typed firmware operations. The current read path turns the identify reply into capabilities;
// other families are explicitly refused until their device adapters are wired through this same serialized queue.

import { capabilitiesFromFloorIdentity } from "../../domain/backend/firmware/capabilities";
import type { FirmwareWorkerRequest, FirmwareWorkerResponse } from "../../domain/backend/firmware/workerProtocol";
import { parseFirmwareWorkerRequest } from "../../domain/backend/firmware/workerProtocol";
import type { LiveSessionService } from "../../domain/backend/live";
import { textKeys } from "../../domain/backend/live/liveResources";
import type { DeviceOperation, DeviceOperationKind } from "../../shared/types/firmwareOperation";
import type { ServerMessage } from "../../shared/protocol/messages";
import { CaptureStoreWorkerAdapter } from "../services/floor/CaptureStoreWorkerAdapter";
import { FirmwareOperationQueue } from "./FirmwareOperationQueue";

/** Maps a worker request family to its UI operation kind. */
function operationKind(request: FirmwareWorkerRequest): DeviceOperationKind {
  if (request.method === "capabilities") return "capability-read";
  if (request.method === "capture-store") return "capture";
  if (request.method === "settings") return "settings-change";
  return "metronome-change";
}

/** Serializes firmware work in the USB worker and translates it to the worker's response envelope. */
export class FirmwareWorkerHost {
  private readonly queue = new FirmwareOperationQueue();

  /** Runs one request; only a read-back capability result is currently implemented. */
  async handle(session: LiveSessionService | null, request: FirmwareWorkerRequest): Promise<FirmwareWorkerResponse> {
    let value: unknown;
    const operation = await this.queue.run(
      request.operationId ?? request.id,
      operationKind(request),
      request.target ?? {},
      async () => {
        const response = await this.response(session, request);
        if (!response.ok) return { result: "failed", detail: response.error.message };
        value = response.value;
        return { result: response.result, ...(response.detail === undefined ? {} : { detail: response.detail }) };
      },
    );
    if (operation.state === "failed") {
      return {
        id: request.id,
        ok: false,
        error: { code: "FIRMWARE_ERROR", message: operation.detail ?? "The firmware operation failed." },
      };
    }
    return {
      id: request.id,
      ok: true,
      result: operation.state as "confirmed" | "unchanged" | "refused" | "unknown" | "cancelled",
      ...(value === undefined ? {} : { value }),
      ...(operation.detail === undefined ? {} : { detail: operation.detail }),
    };
  }

  /** Answers a Workbench firmware ask with the renderer's typed messages. */
  async answerAsk(session: LiveSessionService | null, raw: unknown): Promise<ServerMessage[]> {
    return answerFirmwareAsk(session, raw);
  }

  /** Performs the capabilities read; unsupported families are refused until their adapters exist. */
  private async response(
    session: LiveSessionService | null,
    request: FirmwareWorkerRequest,
  ): Promise<FirmwareWorkerResponse> {
    if (request.method === "capture-store") return this.storeResponse(session, request);
    if (request.method !== "capabilities") {
      return { id: request.id, ok: true, result: "refused", detail: "This firmware operation is not wired yet." };
    }
    if (session === null)
      return { id: request.id, ok: false, error: { code: "NO_SESSION", message: "No live session is open." } };
    const state = capabilitiesFromFloorIdentity(textKeys(session.editor.info()), {
      connectionId: session.syncEpoch,
      floorModel: session.editor.port?.link?.product === 0x424a ? "helix-lt" : "helix-floor",
      capturedAt: new Date().toISOString(),
    });
    return { id: request.id, ok: true, result: "confirmed", value: state };
  }

  /** Reads store state/list pages; mutation actions stay visibly refused until their transaction is implemented. */
  private storeResponse(
    session: LiveSessionService | null,
    request: Extract<FirmwareWorkerRequest, { method: "capture-store" }>,
  ): FirmwareWorkerResponse {
    if (session === null) {
      return { id: request.id, ok: false, error: { code: "NO_SESSION", message: "No live session is open." } };
    }
    const channel = session.editor.librarian;
    if (!channel)
      return { id: request.id, ok: true, result: "refused", detail: "The Floor's librarian channel is unavailable." };
    const adapter = new CaptureStoreWorkerAdapter(channel);
    return this.storeActionResponse(request, adapter, session.syncEpoch);
  }

  /** Dispatches one store action to the reader or its verified write transaction. */
  private storeActionResponse(
    request: Extract<FirmwareWorkerRequest, { method: "capture-store" }>,
    adapter: CaptureStoreWorkerAdapter,
    connectionId: string,
  ): FirmwareWorkerResponse {
    if (["upload", "replace", "preview"].includes(request.params.action)) {
      const write = adapter.upload(request.params);
      return this.writeResponse(request.id, write);
    }
    if (request.params.action === "delete" || request.params.action === "end-preview") {
      if (request.params.number === undefined) {
        return { id: request.id, ok: true, result: "refused", detail: "A deletion needs a number." };
      }
      const write = adapter.delete(request.params.number, request.params.expectedIdentity);
      return this.writeResponse(request.id, write);
    }
    if (request.params.action === "read") {
      if (request.params.number === undefined)
        return { id: request.id, ok: true, result: "refused", detail: "A read needs a number." };
      const read = adapter.read(request.params.number);
      return read.ok
        ? { id: request.id, ok: true, result: "confirmed", value: read.data }
        : { id: request.id, ok: true, result: "refused", detail: read.reason };
    }
    if (request.params.action !== "info" && request.params.action !== "list") {
      return { id: request.id, ok: true, result: "refused", detail: "That capture-store action is not wired yet." };
    }
    const result = request.params.action === "info" ? adapter.info() : adapter.list(connectionId);
    return result.ok
      ? { id: request.id, ok: true, result: "confirmed", value: result.value }
      : { id: request.id, ok: true, result: "refused", detail: result.reason };
  }

  /** Converts an adapter write result into the worker's result envelope. */
  private writeResponse(id: number, write: ReturnType<CaptureStoreWorkerAdapter["upload"]>): FirmwareWorkerResponse {
    return {
      id,
      ok: true,
      result: write.ok ? "confirmed" : write.outcome,
      ...(write.ok ? { value: write.number } : { detail: write.reason }),
    };
  }
}

/** One worker-wide host so its queue serializes every firmware operation for that USB worker. */
export const firmwareWorkerHost = new FirmwareWorkerHost();

/** Answers a Workbench firmware ask with the same operation/capability messages the other pages consume. */
export async function answerFirmwareAsk(session: LiveSessionService | null, raw: unknown): Promise<ServerMessage[]> {
  const request = parseFirmwareWorkerRequest(raw);
  if (request === null) return [{ type: "notice", text: "The firmware request could not be read." }];
  const response = await firmwareWorkerHost.handle(session, request);
  const operation: DeviceOperation = {
    id: request.id,
    kind: operationKind(request),
    target: request.target ?? {},
    state: response.ok ? response.result : "failed",
    progress: { done: response.ok && response.result === "confirmed" ? 1 : 0, total: 1 },
    ...(response.ok
      ? response.detail === undefined
        ? {}
        : { detail: response.detail }
      : { detail: response.error.message }),
    ...(response.ok && response.value !== undefined ? { value: response.value } : {}),
  };
  const messages: ServerMessage[] = [{ type: "firmwareOperation", operation }];
  if (request.method === "capabilities" && response.ok && isCapabilityState(response.value)) {
    messages.push({ type: "firmwareCapabilities", state: response.value });
  }
  return messages;
}

/** Validates the capability-state envelope before sending it to the renderer. */
function isCapabilityState(
  value: unknown,
): value is import("../../shared/types/floorFirmware").FirmwareCapabilityState {
  if (!value || typeof value !== "object") return false;
  const status = (value as { status?: unknown }).status;
  return status === "current" || status === "historical" || status === "unavailable" || status === "malformed";
}
