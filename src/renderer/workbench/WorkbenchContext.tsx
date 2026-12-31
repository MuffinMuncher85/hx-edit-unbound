// React context and selector hooks that connect Workbench components to their provider-scoped Zustand store.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useStore } from "zustand";
import { useHostBridge } from "../shared/host/useHostBridge";
import type { HostBridge } from "../shared/host/useHostBridge";
import { startWorkbenchEngine } from "./WorkbenchFacade";
import type { WorkbenchActions } from "./WorkbenchFacade";
import { selectOverlayOpen } from "./store/overlaySlice";
import { createWorkbenchStore } from "./store/workbenchStore";
import type { WorkbenchStore, WorkbenchStoreApi } from "./store/types";
import { FirmwareCapabilityService } from "./services/FirmwareCapabilityService";

export interface WorkbenchRuntime {
  readonly store: WorkbenchStoreApi;
  readonly bridge: HostBridge;
  readonly ask: HostBridge["ask"];
  readonly actions: WorkbenchActions;
  readonly confirm: (message: string, okLabel?: string, withInput?: boolean | string) => Promise<unknown>;
  readonly answerConfirm: (id: number, answer: unknown) => void;
}

const WorkbenchContext = createContext<WorkbenchRuntime | null>(null);

/** Creates the provider-scoped store; a standalone page (no host bridge) shows the Workbench. */
function createProviderStore(): WorkbenchStoreApi {
  return createWorkbenchStore({ visible: typeof window === "undefined" || !(window.hxApi || window.hxWebview) });
}

/** Subscribes to the store's toast changes and arms or clears the 6000 ms auto-dismiss timer. */
function useToastTimer(store: WorkbenchStoreApi): void {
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

/** Keeps the host's overlay state in sync with the store's overlay predicates. */
function useOverlaySync(store: WorkbenchStoreApi, actions: WorkbenchActions): void {
  useEffect(() => {
    let open = selectOverlayOpen(store.getState());
    actions.setOverlayOpen?.(open);
    return store.subscribe((state) => {
      const next = selectOverlayOpen(state);
      if (next === open) return;
      open = next;
      actions.setOverlayOpen?.(next);
    });
  }, [store, actions]);
}

/** Provides the stable runtime bundle and selector hooks for the Workbench page. */
export function WorkbenchProvider({ children, store: given }: { children?: ReactNode; store?: WorkbenchStoreApi }) {
  const bridge = useHostBridge();
  const [fallback] = useState<WorkbenchStoreApi>(createProviderStore);
  const store = given ?? fallback;
  const actions = useRef<WorkbenchActions>({} as WorkbenchActions).current;
  const confirmSeq = useRef(0);
  const confirmResolvers = useRef(new Map<number, (answer: unknown) => void>());
  const confirm = useCallback(
    (message: string, okLabel?: string, withInput?: boolean | string) =>
      new Promise<unknown>((resolve) => {
        const id = ++confirmSeq.current;
        confirmResolvers.current.set(id, resolve);
        store.getState().setConfirm({
          id,
          message: String(message || ""),
          okLabel: String(okLabel || "OK"),
          withInput: withInput !== undefined,
          initial: typeof withInput === "string" ? withInput : "",
        });
      }),
    [store],
  );
  const answerConfirm = useCallback(
    (id: number, answer: unknown) => {
      const resolve = confirmResolvers.current.get(id);
      confirmResolvers.current.delete(id);
      store.getState().setConfirm(null);
      if (resolve) resolve(answer);
    },
    [store],
  );
  const engineStarted = useRef(false);
  useEffect(() => {
    if (engineStarted.current) return;
    engineStarted.current = true;
    startWorkbenchEngine(bridge, confirm, actions, store);
  }, [bridge, confirm, actions, store]);
  useEffect(() => {
    new FirmwareCapabilityService(bridge).request();
  }, [bridge]);
  useOverlaySync(store, actions);
  useToastTimer(store);
  const runtime = useMemo<WorkbenchRuntime>(
    () => ({ store, bridge, ask: bridge.ask, actions, confirm, answerConfirm }),
    [store, bridge, actions, confirm, answerConfirm],
  );
  return <WorkbenchContext.Provider value={runtime}>{children}</WorkbenchContext.Provider>;
}

/** Returns the stable Workbench runtime bundle; throws outside a provider. */
export function useWorkbenchRuntime(): WorkbenchRuntime {
  const value = useContext(WorkbenchContext);
  if (!value) throw new Error("useWorkbenchRuntime must be used inside WorkbenchProvider");
  return value;
}

/** Returns the stable Workbench runtime bundle, or null outside a provider. */
export function useOptionalWorkbenchRuntime(): WorkbenchRuntime | null {
  return useContext(WorkbenchContext);
}

/** Subscribes to a narrow slice of the Workbench store. */
export function useWorkbenchStore<T>(selector: (state: WorkbenchStore) => T): T {
  return useStore(useWorkbenchRuntime().store, selector);
}

/** Subscribes to a narrow slice of the Workbench store, or returns undefined outside a provider. */
export function useOptionalWorkbenchStore<T>(selector: (state: WorkbenchStore) => T): T | undefined {
  const runtime = useContext(WorkbenchContext);
  if (!runtime) return undefined;
  return useStore(runtime.store, selector);
}
