// Typed request/response and event maps for the preload-to-main IPC boundary.

import type { IPC_CHANNELS } from "./channels";
import type { ServerMessage } from "../protocol/messages";
import type { LiveStatus } from "../types/app";

export type LibraryChooseKind = "nam" | "namFolder" | "picture" | "export" | "open";
export type DropKind = "captures" | "irs";

export interface LibraryChoice {
  kind: LibraryChooseKind;
  id?: string;
}

export interface MessageList {
  messages: ServerMessage[];
}

export interface DropRequest {
  kind: DropKind;
  paths: string[];
}

export interface ToneKeyStatus {
  file: string;
  saved: boolean;
}

export interface ToneKeyResult {
  ok: boolean;
  error?: string;
}

export type MenuAction = "tuner" | "nextPreset" | "reloadFloor";

export interface CommandRequest {
  name: string;
  value?: unknown;
}

export interface IpcInvokeMap {
  [IPC_CHANNELS.choose]: { request: LibraryChoice; response: ServerMessage[] };
  [IPC_CHANNELS.drop]: { request: DropRequest; response: ServerMessage[] };
  [IPC_CHANNELS.savePreset]: { request: void; response: ServerMessage[] };
  [IPC_CHANNELS.boot]: { request: void; response: ServerMessage[] };
  [IPC_CHANNELS.command]: { request: CommandRequest; response: ServerMessage[] };
  [IPC_CHANNELS.liveStatus]: { request: void; response: LiveStatus };
  [IPC_CHANNELS.keyStatus]: { request: void; response: ToneKeyStatus | null };
  [IPC_CHANNELS.keySave]: { request: string; response: ToneKeyResult };
  [IPC_CHANNELS.keyRemove]: { request: void; response: ToneKeyResult };
  [IPC_CHANNELS.keyClose]: { request: void; response: boolean };
}

export interface IpcEventMap {
  [IPC_CHANNELS.messages]: ServerMessage[];
  [IPC_CHANNELS.action]: MenuAction;
}

export type InvokeChannel = keyof IpcInvokeMap;
export type InvokeRequest<C extends InvokeChannel> = IpcInvokeMap[C]["request"];
export type InvokeResponse<C extends InvokeChannel> = IpcInvokeMap[C]["response"];
export type EventChannel = keyof IpcEventMap;
export type EventPayload<C extends EventChannel> = IpcEventMap[C];
