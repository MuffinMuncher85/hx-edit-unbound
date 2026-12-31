// Request/response shapes and payload checks for the main-process USB session worker client.

import { type LiveWorkerOpenOptions, type LiveWorkerOpenResult } from "../../domain/backend/live/liveWorkerProtocol";
import type { FirmwareWorkerRequest } from "../../domain/backend/firmware/workerProtocol";
import type { ServerMessage } from "../../shared/protocol/messages";

export type LiveWorkerBody =
  | { method: "open"; options: LiveWorkerOpenOptions }
  | { method: "boot" }
  | { method: "ask"; request: unknown }
  | { method: "poll" }
  | { method: "preset" }
  | { method: "import-document"; document: unknown }
  | { method: "import-native"; data: Uint8Array; filename: string }
  | { method: "import-nam"; data: Uint8Array; filename: string }
  | { method: "import-capture"; data: Uint8Array; filename: string }
  | { method: "import-ir"; data: Uint8Array; filename: string }
  | { method: "import-picture"; value: unknown }
  | { method: "export-native"; suffix?: string }
  | { method: "export-nam"; identity: string }
  | { method: "library-view" }
  | { method: "status" }
  | { method: "firmware"; request: FirmwareWorkerRequest }
  | { method: "close" };

/** Checks whether the value is a record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Implements the `messagesOf` helper in the live worker payloads module. */
export function messagesOf(payload: unknown): ServerMessage[] {
  if (!Array.isArray(payload)) throw new Error("the live worker answered with a non-list message payload");
  return payload as ServerMessage[];
}

/** Opens the result of. */
export function openResultOf(payload: unknown): LiveWorkerOpenResult {
  if (!isRecord(payload) || !isRecord(payload.folders) || !Array.isArray(payload.boot)) {
    throw new Error("the live worker answered the open request without folders and boot messages");
  }
  const folders: Record<string, string> = {};
  for (const [host, folder] of Object.entries(payload.folders)) {
    if (typeof folder === "string") folders[host] = folder;
  }
  return { folders, boot: payload.boot as ServerMessage[] };
}

/** Exports the file of. */
export function exportFileOf(payload: unknown): [string, Uint8Array] | null {
  if (payload === null) return null;
  if (!Array.isArray(payload) || payload.length !== 2) {
    throw new Error("the live worker answered the native export without a file");
  }
  const name = payload[0];
  const data = payload[1];
  if (typeof name !== "string" || !(data instanceof Uint8Array)) {
    throw new Error("the live worker answered the native export with a malformed file");
  }
  return [name, data];
}
