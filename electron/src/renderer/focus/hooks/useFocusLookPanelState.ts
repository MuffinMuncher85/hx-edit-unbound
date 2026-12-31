// Narrow selectors for the Focus look panel's UI-only search, tab and part fields.

import { useShallow } from "zustand/react/shallow";
import { useFocusStore } from "../FocusContext";

/** Subscribes to the look panel's search and tab fields, ignoring the rest of the Focus store. */
export function useFocusLookPanelState() {
  return useFocusStore(
    useShallow((s) => ({
      lookOpen: s.lookOpen,
      lookTab: s.lookTab,
      lookPart: s.lookPart,
      lookKind: s.lookKind,
      lookFind: s.lookFind,
    })),
  );
}
