// React hook that manages setlist browsing state and preset loading from other setlists.

import { useWorkbenchRuntime } from "../WorkbenchContext";

export interface SetlistBrowseHook {
  look(index: number): void;
  retry(setlist: unknown): void;
}

// Looking at another setlist without loading it: the engine owns the list, its read state and
// the return-to-loaded-setlist rule. This is the component-facing command surface.
export function useSetlistBrowse(): SetlistBrowseHook {
  const { actions } = useWorkbenchRuntime();
  return {
    /** Implements the `look` helper in the use setlist browse module. */
    look: (index) => actions.lookAtSetlist(index),
    /** Implements the `retry` helper in the use setlist browse module. */
    retry: (setlist) => actions.retrySetlist(setlist),
  };
}
