// Factory for the Workbench Zustand store and the read-only server snapshot reader adapter.

import { createStore } from "zustand/vanilla";
import type { ServerSnapshot } from "../services/ServerSnapshotStore";
import { SERVER_FIELDS } from "../services/ServerSnapshotStore";
import { createChainSlice } from "./chainSlice";
import { createInspectorSlice } from "./inspectorSlice";
import { createLayoutSlice } from "./layoutSlice";
import { createOverlaySlice } from "./overlaySlice";
import { createPresetSlice } from "./presetSlice";
import { createServerSlice } from "./serverSlice";
import type { WorkbenchStore, WorkbenchStoreApi, WorkbenchStoreOptions } from "./types";
import { createViewsSlice } from "./viewsSlice";

const SNAPSHOT_KEYS = [
  ...SERVER_FIELDS,
  "pins",
  "usage",
  "previews",
  "visible",
  "toneTray",
] as const satisfies ReadonlyArray<keyof ServerSnapshot>;

/** Returns whether a standalone renderer without a host bridge should show the Workbench. */
function defaultVisible(): boolean {
  return typeof window === "undefined" || !(window.hxApi || window.hxWebview);
}

/** Creates a brand-new, isolated Workbench store; the visible option seeds the server snapshot. */
export function createWorkbenchStore(options: WorkbenchStoreOptions = {}): WorkbenchStoreApi {
  const visible = options.visible ?? defaultVisible();
  return createStore<WorkbenchStore>()((...args) => ({
    ...createServerSlice(visible)(...args),
    ...createChainSlice(...args),
    ...createInspectorSlice(...args),
    ...createLayoutSlice(...args),
    ...createPresetSlice(...args),
    ...createViewsSlice(...args),
    ...createOverlaySlice(...args),
  }));
}

/** Builds a read-only ServerSnapshot whose getters always read the store's current snapshot. */
export function createServerReader(store: WorkbenchStoreApi): ServerSnapshot {
  const reader = {} as ServerSnapshot;
  for (const key of SNAPSHOT_KEYS) {
    Object.defineProperty(reader, key, {
      enumerable: true,
      get: () => store.getState().server[key],
    });
  }
  return reader;
}
