// Factory for the isolated Focus Mode Zustand store.

import { createStore } from "zustand/vanilla";
import type { StateCreator, StoreApi } from "zustand";
import { createFocusServerSlice } from "./focusServerSlice";
import type { FocusServerSlice } from "./focusServerSlice";
import { createFocusUiSlice } from "./focusUiSlice";
import type { FocusUiSlice } from "./focusUiSlice";

export interface FocusStoreOptions {
  visible?: boolean;
}

export type FocusStore = FocusServerSlice & FocusUiSlice;
export type FocusStoreApi = StoreApi<FocusStore>;
export type FocusSliceCreator<T> = StateCreator<FocusStore, [], [], T>;

/** Returns whether a standalone renderer without a host bridge should show Focus Mode. */
function defaultVisible(): boolean {
  return typeof window === "undefined" || !(window.hxApi || window.hxWebview);
}

/** Creates a brand-new, isolated Focus Mode store; the visible option seeds the visibility flag. */
export function createFocusStore(options: FocusStoreOptions = {}): FocusStoreApi {
  const visible = options.visible ?? defaultVisible();
  return createStore<FocusStore>()((...args) => ({
    ...createFocusServerSlice(visible)(...args),
    ...createFocusUiSlice()(...args),
  }));
}
