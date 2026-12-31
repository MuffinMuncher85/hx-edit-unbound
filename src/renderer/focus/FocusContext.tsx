// React context and selector hooks that connect Focus Mode to its provider-scoped Zustand store.

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useStore } from "zustand";
import { useHostBridge } from "../shared/host/useHostBridge";
import type { HostBridge } from "../shared/host/useHostBridge";
import { createFocusStore } from "./store/focusStore";
import type { FocusStore, FocusStoreApi } from "./store/focusStore";
import type { ServerMessage } from "../../shared/protocol/messages";
import { metronomeView } from "../workbench/services/MetronomeService";
import { namePreferenceService } from "../workbench/services/NamePreferenceService";
import type { SettingsReading } from "../../shared/types/floorSettings";

export interface FocusRuntime {
  readonly store: FocusStoreApi;
  readonly ask: HostBridge["ask"];
}

const FocusContext = createContext<FocusRuntime | null>(null);

/** Creates a provider-scoped store; a standalone page (no host bridge) shows Focus Mode. */
function createProviderStore(): FocusStoreApi {
  return createFocusStore({ visible: typeof window === "undefined" || !(window.hxApi || window.hxWebview) });
}

/** Subscribes to the store's toast changes and arms or clears the 6000 ms auto-dismiss timer. */
function useFocusToastTimer(store: FocusStoreApi): void {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    /** Starts a fresh 6000 ms timer for a visible toast, or stops the timer when the toast is empty. */
    const schedule = (text: string, id: number): void => {
      if (timer) clearTimeout(timer);
      timer = null;
      if (!text) return;
      timer = setTimeout(() => {
        if (store.getState().toastId === id) store.getState().clearToast();
      }, 6000);
    };
    const initial = store.getState();
    schedule(initial.toast, initial.toastId);
    const unsubscribe = store.subscribe((state, previous) => {
      if (state.toast !== previous.toast || state.toastId !== previous.toastId) schedule(state.toast, state.toastId);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [store]);
}

/** Provides the stable Focus runtime bundle and selector hooks. */
export function FocusProvider({ children, store: given }: { children?: ReactNode; store?: FocusStoreApi }) {
  const bridge = useHostBridge();
  const [fallback] = useState<FocusStoreApi>(createProviderStore);
  const store = given ?? fallback;
  useEffect(
    () =>
      bridge.setReceiver((message) => {
        metronomeView.receive(message as ServerMessage);
        const input = message as { type?: unknown; reading?: unknown };
        if (input.type === "floorSettingsReading" && input.reading)
          store.getState().setModelNames(namePreferenceService.observe(input.reading as SettingsReading));
        store.getState().applyFocusMessage(message);
      }),
    [bridge, store],
  );
  useFocusToastTimer(store);
  const runtime = useMemo<FocusRuntime>(() => ({ store, ask: bridge.ask }), [store, bridge.ask]);
  return <FocusContext.Provider value={runtime}>{children}</FocusContext.Provider>;
}

/** Returns the stable Focus runtime bundle; throws outside a provider. */
export function useFocusRuntime(): FocusRuntime {
  const value = useContext(FocusContext);
  if (!value) throw new Error("useFocusRuntime must be used inside FocusProvider");
  return value;
}

/** Subscribes to a narrow slice of the Focus store. */
export function useFocusStore<T>(selector: (state: FocusStore) => T): T {
  return useStore(useFocusRuntime().store, selector);
}
