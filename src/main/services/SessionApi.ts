// The subset of a session the local HTTP-shaped API serves; the demo session and the live worker client both
// satisfy it. Library file routes are optional because the live session serves them through its own ports.

import type { ServerMessage } from "../../shared/protocol/messages";

export interface LocalSessionApi {
  bootMessages(): ServerMessage[] | Promise<ServerMessage[]>;
  handle(request: unknown): ServerMessage[] | Promise<ServerMessage[]>;
  presetDocument(): unknown | Promise<unknown>;
  importDocument(document: unknown): ServerMessage[] | Promise<ServerMessage[]>;
  importNativeData(data: Uint8Array, filename: string): ServerMessage[] | Promise<ServerMessage[]>;
  exportNativeData(suffix?: string): [string, Uint8Array] | null | Promise<[string, Uint8Array] | null>;
  importNamData?(data: Uint8Array, filename: string): ServerMessage[] | Promise<ServerMessage[]>;
  importCaptureData?(data: Uint8Array, filename: string): ServerMessage[] | Promise<ServerMessage[]>;
  importIrData?(data: Uint8Array, filename: string): ServerMessage[] | Promise<ServerMessage[]>;
  importDemoPicture?(value: unknown): ServerMessage[] | Promise<ServerMessage[]>;
  exportNamData?(identity: string): [string, Uint8Array] | null | Promise<[string, Uint8Array] | null>;
}
