import { useWorkbench } from "../WorkbenchContext";

export interface SetlistBrowseHook {
  look(index: number): void;
  retry(setlist: unknown): void;
}

// Looking at another setlist without loading it: the engine owns the list, its read state and
// the return-to-loaded-setlist rule. This is the component-facing command surface.
export function useSetlistBrowse(): SetlistBrowseHook {
  const { actions } = useWorkbench();
  return {
    look: (index) => actions.lookAtSetlist(index),
    retry: (setlist) => actions.retrySetlist(setlist),
  };
}
