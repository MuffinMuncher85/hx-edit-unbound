// The page's only connection to the preload host. One bridge owns the window.hxApi / legacy hxWebview
// listener and holds messages until the current page has registered its receiver.

import { createContext, createElement, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { HostMessageEvent, WorkbenchApi } from "../../../shared/ipc/preload-api";
import type { ServerMessage } from "../../../shared/protocol/messages";
import type { LiveStatus } from "../../../shared/types/app";

export interface HostBridge {
  ask(name: string, value?: unknown): void;
  deliver(message: ServerMessage): void;
  liveStatus(): Promise<LiveStatus>;
  reloadBoot(): Promise<ServerMessage[]>;
  setReceiver(next: ((message: ServerMessage) => void) | null): () => void;
  connect(): void;
  disconnect(): void;
}

const HostBridgeContext = createContext<HostBridge | null>(null);

/** Creates the host bridge. */
export function createHostBridge(
  host: WorkbenchApi | null | undefined = typeof window !== "undefined" ? window.hxApi || window.hxWebview : null,
): HostBridge {
  let receiver: ((message: ServerMessage) => void) | null = null;
  let connected = false;
  let listener: ((event: HostMessageEvent) => void) | null = null;
  const queue: ServerMessage[] = [];

  /** Implements the `deliver` helper in the use host bridge module. */
  const deliver = (message: ServerMessage): void => {
    if (typeof receiver === "function") receiver(message);
    else queue.push(message);
  };
  /** Sets the receiver. */
  const setReceiver = (next: ((message: ServerMessage) => void) | null): (() => void) => {
    receiver = typeof next === "function" ? next : null;
    if (receiver) {
      const pending = queue.splice(0);
      for (const message of pending) receiver(message);
    }
    return () => {
      if (receiver === next) receiver = null;
    };
  };
  /** Implements the `ask` helper in the use host bridge module. */
  const ask = (name: string, value?: unknown): void => {
    if (host && typeof host.postMessage === "function") {
      host.postMessage(JSON.stringify({ name, value: value ?? null }));
    }
  };
  /** Implements the `liveStatus` helper in the use host bridge module. */
  const liveStatus = (): Promise<LiveStatus> => {
    if (!host || typeof host.liveStatus !== "function")
      return Promise.reject(new Error("The live status is not available."));
    return host.liveStatus();
  };
  /** Implements the `reloadBoot` helper in the use host bridge module. */
  const reloadBoot = (): Promise<ServerMessage[]> => {
    if (!host || typeof host.reloadBoot !== "function")
      return Promise.reject(new Error("The boot state is not available."));
    return host.reloadBoot();
  };
  /** Implements the `connect` operation. */
  const connect = (): void => {
    if (connected || !host || typeof host.addEventListener !== "function") return;
    connected = true;
    listener = (event) => deliver(event && event.data !== undefined ? event.data : (event as unknown as ServerMessage));
    host.addEventListener("message", listener);
  };
  /** Implements the `disconnect` helper in the use host bridge module. */
  const disconnect = (): void => {
    if (!connected) return;
    connected = false;
    if (host && typeof host.removeEventListener === "function" && listener)
      host.removeEventListener("message", listener);
    listener = null;
  };

  return { ask, deliver, liveStatus, reloadBoot, setReceiver, connect, disconnect };
}

/** Implements the `HostBridgeProvider` helper in the use host bridge module. */
export function HostBridgeProvider({ bridge, children }: { bridge?: HostBridge | null; children?: ReactNode }) {
  const [fallback] = useState<HostBridge>(() => bridge || createHostBridge());
  const value = bridge || fallback;
  // The app connects early during startup so the preload's boot messages are not missed. This
  // effect is the owning lifecycle in a normally mounted React tree (and tears the listener down).
  useEffect(() => {
    value.connect();
    return () => value.disconnect();
  }, [value]);
  return createElement(HostBridgeContext.Provider, { value }, children);
}

/** Provides the React hook state and behavior for host bridge. */
export function useHostBridge(): HostBridge {
  const bridge = useContext(HostBridgeContext);
  if (!bridge) throw new Error("useHostBridge must be used inside HostBridgeProvider");
  return bridge;
}

// For a component that may also be mounted by the transitional imperative page code, which can
// pass the bridge's ask function directly. The app's real tree always has the provider.
export function useOptionalHostBridge(): HostBridge | null {
  return useContext(HostBridgeContext);
}
