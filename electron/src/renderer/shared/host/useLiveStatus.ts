// The live banner's polling: the session's live status says whether a Helix answers and what changed; when it
// changed, the boot state is read again and every message goes back to the mounted page.

import { useEffect, useRef, useState } from "react";
import type { ServerMessage } from "../../../shared/protocol/messages";
import type { LiveStatus } from "../../../shared/types/app";

export type { LiveStatus } from "../../../shared/types/app";

/** Returns the live status text. */
export function liveStatusText(status: LiveStatus | null | undefined): string {
  if (!status) return "HELIX · reading the edit buffer…";
  if (status.live) {
    return (
      `LIVE · ${status.model || "Helix"} · setlist ${(status.setlist || 0) + 1} preset ${(status.preset || 0) + 1}` +
      ` · ${status.name || "(unnamed)"}${status.modified ? " · edited" : ""}`
    );
  }
  return `NOT CONNECTED${status.error ? " · " + status.error : ""}`;
}

export interface LivePollerOptions {
  receive: (message: ServerMessage) => void;
  liveStatus: () => Promise<LiveStatus>;
  reloadBoot: () => Promise<ServerMessage[]>;
  reload?: () => void;
  onStatus?: (status: LiveStatus) => void;
  intervalMs?: number;
  setIntervalImpl?: (callback: () => void, timeout?: number) => number;
  clearIntervalImpl?: (id: number) => void;
}

export interface LivePoller {
  refresh(): Promise<void>;
  loadState(): Promise<void>;
  start(): void;
  stop(): void;
}

// The polling state machine, without React, so tests can exercise the same request/order rules.
export function createLivePoller({
  receive,
  liveStatus,
  reloadBoot,
  reload,
  onStatus = () => {},
  intervalMs = 5000,
  setIntervalImpl = setInterval as (callback: () => void, timeout?: number) => number,
  clearIntervalImpl = clearInterval as (id: number) => void,
}: LivePollerOptions): LivePoller {
  let loading = false;
  let pending = false;
  let refreshing = false;
  let stopped = false;
  let timer: number | null = null;
  /** Loads the state. */
  const loadState = async (): Promise<void> => {
    if (loading) {
      pending = true;
      return;
    }
    loading = true;
    try {
      const messages = await reloadBoot();
      for (const message of Array.isArray(messages) ? messages : []) receive(message as ServerMessage);
    } catch {
      if (reload) reload();
      else if (typeof window !== "undefined" && window.location) window.location.reload();
    } finally {
      loading = false;
      if (pending) {
        pending = false;
        await loadState();
      }
    }
  };

  /** Implements the `refresh` helper in the use live status module. */
  const refresh = async (): Promise<void> => {
    if (refreshing || stopped) return;
    refreshing = true;
    try {
      const next = await liveStatus();
      onStatus(next);
      if (next && next.live && next.changed) await loadState();
    } catch {
      onStatus({ live: false, error: "the unit is not answering" });
    } finally {
      refreshing = false;
    }
  };

  return {
    refresh,
    loadState,
    /** Implements the `start` operation. */
    start() {
      if (timer !== null) return;
      stopped = false;
      void refresh();
      timer = setIntervalImpl(() => {
        if (!stopped) void refresh();
      }, intervalMs);
    },
    /** Implements the `stop` operation. */
    stop() {
      stopped = true;
      if (timer !== null) clearIntervalImpl(timer);
      timer = null;
    },
  };
}

export interface UseLiveStatusOptions {
  receive: (message: ServerMessage) => void;
  liveStatus: () => Promise<LiveStatus>;
  reloadBoot: () => Promise<ServerMessage[]>;
  reload?: () => void;
  intervalMs?: number;
}

/** Provides the React hook state and behavior for live status. */
export function useLiveStatus({ receive, liveStatus, reloadBoot, reload, intervalMs = 5000 }: UseLiveStatusOptions): {
  status: LiveStatus | null;
} {
  const [status, setStatus] = useState<LiveStatus | null>(null);
  const options = useRef<{
    receive: (message: ServerMessage) => void;
    liveStatus: () => Promise<LiveStatus>;
    reloadBoot: () => Promise<ServerMessage[]>;
    reload?: () => void;
  }>({ receive, liveStatus, reloadBoot });
  options.current = { receive, liveStatus, reloadBoot, reload };

  useEffect(() => {
    const poller = createLivePoller({
      /** Implements the `receive` helper in the use live status module. */
      receive: (message) => options.current.receive?.(message),
      /** Implements the `liveStatus` helper in the use live status module. */
      liveStatus: () => options.current.liveStatus(),
      /** Implements the `reloadBoot` helper in the use live status module. */
      reloadBoot: () => options.current.reloadBoot(),
      /** Implements the `reload` helper in the use live status module. */
      reload: () => options.current.reload?.(),
      onStatus: setStatus,
      intervalMs,
    });
    poller.start();
    const onVisibility = (): void => {
      if (document.visibilityState === "visible") void poller.loadState();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      poller.stop();
    };
  }, [intervalMs]);

  return { status };
}
