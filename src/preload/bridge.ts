// The Workbench page's host inside the desktop app: the typed WorkbenchApi contract, wired to the app's IPC
// session channels and native dialogs.

import { IPC_CHANNELS } from "../shared/ipc/channels";
import type { HostMessageEvent, HostMessageListener } from "../shared/ipc/preload-api";
import type { ServerMessage } from "../shared/protocol/messages";
import type { LiveStatus } from "../shared/types/app";

export interface BridgeOptions {
  baseUrl: string;
  invoke: (channel: string, payload?: unknown) => Promise<unknown>;
}

export interface HostWebview {
  addEventListener(type: "message", listener: HostMessageListener): void;
  removeEventListener(type: "message", listener: HostMessageListener): void;
  postMessage(raw: unknown): void;
}

export interface HostBridge {
  action(request: unknown): Promise<ServerMessage[]>;
  boot(): Promise<ServerMessage[]>;
  deliver(messages: unknown): ServerMessage[];
  dropFiles(kind: string, paths: unknown): Promise<ServerMessage[]>;
  liveStatus(): Promise<LiveStatus>;
  reloadBoot(): Promise<ServerMessage[]>;
  webview: HostWebview;
}

interface RequestShape {
  name?: unknown;
  value?: unknown;
}

const isString = (value: unknown): value is string => typeof value === "string";

export function createBridge({ baseUrl, invoke }: BridgeOptions): HostBridge {
  const listeners = new Set<HostMessageListener>();
  let actionQueue: Promise<unknown> = Promise.resolve();
  const url = (route: string): string => new URL(route, baseUrl).href;

  const deliver = (messages: unknown): ServerMessage[] => {
    const list = messagesOf(messages);
    for (const data of list) deliverOne(data);
    return list;
  };

  const deliverOne = (data: ServerMessage): void => {
    if (data.type === "demoNavigate" && typeof window !== "undefined" && window.location) {
      window.location.assign(url(data.href));
      return;
    }
    for (const callback of Array.from(listeners)) {
      try {
        callback({ data } as HostMessageEvent);
      } catch (error) {
        console.error(error);
      }
    }
  };

  const notice = (text: string): ServerMessage[] => [{ type: "notice", text }];

  const invokeMessages = async (channel: string, payload?: unknown): Promise<ServerMessage[]> =>
    messagesOf(await invoke(channel, payload));

  // One request at a time, in order: a drag's begin/move/end must not overtake.
  const action = (request: unknown): Promise<ServerMessage[]> => {
    actionQueue = actionQueue
      .catch(() => undefined)
      .then(() => invokeMessages(IPC_CHANNELS.command, request))
      .then(deliver)
      .catch((error) => deliver(responseNotice(error)));
    return actionQueue as Promise<ServerMessage[]>;
  };

  const webview: HostWebview = {
    addEventListener(type, callback) {
      if (type === "message" && typeof callback === "function") listeners.add(callback);
    },
    removeEventListener(type, callback) {
      if (type === "message") listeners.delete(callback);
    },
    postMessage(raw) {
      const request = parseRequest(raw);
      if (!request) return;
      if (request.name === "choose") {
        void Promise.resolve()
          .then(() => invoke(IPC_CHANNELS.choose, request.value))
          .then((messages) => {
            if (messages) deliver(messages);
          })
          .catch((error) => deliver(notice(`Could not choose a file: ${(error as Error).message}`)));
        return;
      }
      void action(request);
    },
  };

  const dropFiles = (kind: string, paths: unknown): Promise<ServerMessage[]> => {
    const list = Array.isArray(paths) ? paths.filter((file) => isString(file) && file) : [];
    if (!list.length) return Promise.resolve([]);
    return Promise.resolve()
      .then(() => invoke(IPC_CHANNELS.drop, { kind, paths: list }))
      .then((messages) => {
        if (messages) deliver(messages);
        return messagesOf(messages);
      })
      .catch((error) => deliver(notice(`Could not import the dropped files: ${(error as Error).message}`)));
  };

  // workbench.html asks for its boot state once it has loaded: the session's catalog, preset, library, look...
  const boot = (): Promise<ServerMessage[]> =>
    invokeMessages(IPC_CHANNELS.boot)
      .then(deliver)
      .catch((error) => deliver(responseNotice(error)));

  const reloadBoot = (): Promise<ServerMessage[]> => invokeMessages(IPC_CHANNELS.boot);

  const liveStatus = async (): Promise<LiveStatus> => {
    const status = await invoke(IPC_CHANNELS.liveStatus);
    return status && typeof status === "object" ? (status as LiveStatus) : {};
  };

  return { action, boot, deliver, dropFiles, liveStatus, reloadBoot, webview };
}

function messagesOf(messages: unknown): ServerMessage[] {
  return Array.isArray(messages) ? (messages as ServerMessage[]) : [];
}

function parseRequest(raw: unknown): RequestShape | null {
  let request: unknown = raw;
  if (typeof raw === "string") {
    try {
      request = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!request || typeof request !== "object") return null;
  const candidate = request as RequestShape;
  return isString(candidate.name) ? candidate : null;
}

function responseNotice(error: unknown): ServerMessage[] {
  const detail = error instanceof Error ? error.message.trim() : "";
  const text = detail
    ? `The local Workbench session is not responding: ${detail}`
    : "The local Workbench session is not responding.";
  return [{ type: "notice", text }];
}
