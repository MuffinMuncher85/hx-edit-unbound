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
  dropFiles(kind: string, paths: unknown, unresolved?: unknown): Promise<ServerMessage[]>;
  liveStatus(): Promise<LiveStatus>;
  reloadBoot(): Promise<ServerMessage[]>;
  webview: HostWebview;
}

interface RequestShape {
  name?: unknown;
  value?: unknown;
}

/** Checks whether the value is a string. */
const isString = (value: unknown): value is string => typeof value === "string";

/** Creates the bridge. */
export function createBridge({ baseUrl, invoke }: BridgeOptions): HostBridge {
  const listeners = new Set<HostMessageListener>();
  let actionQueue: Promise<unknown> = Promise.resolve();
  /** Implements the `url` helper in the bridge module. */
  const url = (route: string): string => new URL(route, baseUrl).href;

  /** Implements the `deliver` helper in the bridge module. */
  const deliver = (messages: unknown): ServerMessage[] => {
    const list = messagesOf(messages);
    for (const data of list) deliverOne(data);
    return list;
  };

  /** Implements the `deliverOne` helper in the bridge module. */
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

  /** Implements the `notice` helper in the bridge module. */
  const notice = (text: string): ServerMessage[] => [{ type: "notice", text }];

  /** Returns the invoke messages. */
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
    /** Adds the event listener. */
    addEventListener(type, callback) {
      if (type === "message" && typeof callback === "function") listeners.add(callback);
    },
    /** Removes the event listener. */
    removeEventListener(type, callback) {
      if (type === "message") listeners.delete(callback);
    },
    /** Returns the post message. */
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

  /** Implements the `dropFiles` helper in the bridge module. */
  const dropFiles = (kind: string, paths: unknown, unresolved?: unknown): Promise<ServerMessage[]> => {
    const list = Array.isArray(paths) ? paths.filter((file) => isString(file) && file) : [];
    const unresolvedNames = Array.isArray(unresolved) ? unresolved.filter((file) => isString(file) && file) : [];
    if (!list.length && !unresolvedNames.length) return Promise.resolve([]);
    return Promise.resolve()
      .then(() =>
        invoke(IPC_CHANNELS.drop, {
          kind,
          paths: list,
          ...(unresolvedNames.length ? { unresolved: unresolvedNames } : {}),
        }),
      )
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

  /** Implements the `reloadBoot` helper in the bridge module. */
  const reloadBoot = (): Promise<ServerMessage[]> => invokeMessages(IPC_CHANNELS.boot);

  /** Implements the `liveStatus` helper in the bridge module. */
  const liveStatus = async (): Promise<LiveStatus> => {
    const status = await invoke(IPC_CHANNELS.liveStatus);
    return status && typeof status === "object" ? (status as LiveStatus) : {};
  };

  return { action, boot, deliver, dropFiles, liveStatus, reloadBoot, webview };
}

/** Implements the `messagesOf` helper in the bridge module. */
function messagesOf(messages: unknown): ServerMessage[] {
  return Array.isArray(messages) ? (messages as ServerMessage[]) : [];
}

/** Parses the request. */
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

/** Implements the `responseNotice` helper in the bridge module. */
function responseNotice(error: unknown): ServerMessage[] {
  const detail = error instanceof Error ? error.message.trim() : "";
  const text = detail
    ? `The local Workbench session is not responding: ${detail}`
    : "The local Workbench session is not responding.";
  return [{ type: "notice", text }];
}
