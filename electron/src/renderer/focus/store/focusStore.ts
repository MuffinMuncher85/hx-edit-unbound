// Factory for the isolated Focus Mode Zustand store.

import { createStore } from "zustand/vanilla";
import type { StateCreator, StoreApi } from "zustand";
import { createFocusServerSlice } from "./focusServerSlice";
import type { FocusServerSlice } from "./focusServerSlice";
import { createFocusUiSlice } from "./focusUiSlice";
import type { FocusUiSlice } from "./focusUiSlice";
import type { ModelNameChoice } from "../../../domain/backend/catalog/namCatalog";
import { namePreferenceService } from "../../workbench/services/NamePreferenceService";

export interface FocusStoreOptions {
  visible?: boolean;
}

interface FocusNameSlice {
  modelNames: ModelNameChoice | null;
  setModelNames(choice: ModelNameChoice | null): void;
}

export type FocusStore = FocusServerSlice & FocusUiSlice & FocusNameSlice;
export type FocusStoreApi = StoreApi<FocusStore>;

/** Creates the name-choice slice from the last valid Floor reading, never overriding it with a local preference. */
function createFocusNameSlice(): StateCreator<FocusStore, [], [], FocusNameSlice> {
  return (set) => ({
    modelNames: namePreferenceService.current(),
    setModelNames: (modelNames) => set({ modelNames }),
  });
}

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
    ...createFocusNameSlice()(...args),
  }));
}
