// Focus Mode UI slice: picker, look-panel filters, floor preview toggle and toast state.

import type { StateCreator } from "zustand";
import type { FocusStore } from "./focusStore";

export interface FocusUiSlice {
  picking: string | null;
  pickedKind: string;
  pickerQuery: string;
  lookOpen: boolean;
  lookTab: string;
  lookPart: string;
  lookKind: string | null;
  lookFind: string;
  floorPreview: boolean;
  toast: string;
  toastId: number;
  openPicker(kind: string, pickedKind?: string): void;
  closePicker(): void;
  setPickerKind(kind: string): void;
  setPickerQuery(query: string): void;
  openLook(tab?: string): void;
  closeLook(): void;
  setLookTab(tab: string): void;
  setLookPart(part: string): void;
  setLookKind(kind: string | null): void;
  setLookFind(text: string): void;
  setFloorPreview(on: boolean): void;
  showToast(text: string): void;
  clearToast(): void;
}

type FocusUiCreator = StateCreator<FocusStore, [], [], FocusUiSlice>;
type FocusUiSet = Parameters<FocusUiCreator>[0];
type FocusUiGet = Parameters<FocusUiCreator>[1];

const FOCUS_UI_INITIAL = {
  picking: null,
  pickedKind: "",
  pickerQuery: "",
  lookOpen: false,
  lookTab: "block",
  lookPart: "scene",
  lookKind: null,
  lookFind: "",
  floorPreview: true,
  toast: "",
  toastId: 0,
} as const;

/** Creates the Focus UI slice with typed, guarded actions. */
export function createFocusUiSlice(): FocusUiCreator {
  return (set, get) => ({
    ...FOCUS_UI_INITIAL,
    ...pickerActions(set, get),
    ...lookActions(set, get),
    ...toastActions(set, get),
  });
}

/** The model-picker actions: open, close, kind switch and query. */
function pickerActions(
  set: FocusUiSet,
  get: FocusUiGet,
): Pick<FocusUiSlice, "openPicker" | "closePicker" | "setPickerKind" | "setPickerQuery"> {
  return {
    /** Opens the model picker for a kind, resetting the previous picker kind and query. */
    openPicker: (kind, pickedKind) =>
      set({ picking: String(kind || ""), pickedKind: String(pickedKind || ""), pickerQuery: "" }),
    /** Closes the model picker; closing an already-closed picker is a no-op. */
    closePicker: () => {
      if (!get().picking) return;
      set({ picking: null });
    },
    /** Switches the picker kind and clears its query. */
    setPickerKind: (kind) => set({ pickedKind: String(kind || ""), pickerQuery: "" }),
    /** Updates the picker search query. */
    setPickerQuery: (query) => set({ pickerQuery: String(query || "") }),
  };
}

/** The look-panel actions: open, close, tab, part, kind, search and floor preview. */
function lookActions(
  set: FocusUiSet,
  get: FocusUiGet,
): Pick<
  FocusUiSlice,
  "openLook" | "closeLook" | "setLookTab" | "setLookPart" | "setLookKind" | "setLookFind" | "setFloorPreview"
> {
  return {
    /** Opens the look panel with a fresh tab, part, find and kind state. */
    openLook: (tab) =>
      set({
        lookOpen: true,
        picking: null,
        lookTab: String(tab || "preset"),
        lookPart: "scene",
        lookFind: "",
        lookKind: null,
      }),
    /** Closes the look panel; closing an already-closed panel is a no-op. */
    closeLook: () => {
      if (!get().lookOpen) return;
      set({ lookOpen: false });
    },
    /** Switches the look tab and clears the look kind filter. */
    setLookTab: (tab) => set({ lookTab: String(tab || ""), lookKind: null }),
    /** Sets the look panel part filter. */
    setLookPart: (part) => set({ lookPart: String(part || "scene") }),
    /** Sets or clears the look kind filter. */
    setLookKind: (kind) => set({ lookKind: kind ?? null }),
    /** Sets the look search text. */
    setLookFind: (text) => set({ lookFind: String(text || "") }),
    /** Shows or hides the Floor preview in Focus Mode. */
    setFloorPreview: (on) => set({ floorPreview: on === true }),
  };
}

/** The toast actions: show and guarded clear. */
function toastActions(set: FocusUiSet, get: FocusUiGet): Pick<FocusUiSlice, "showToast" | "clearToast"> {
  return {
    /** Shows a toast and refreshes its timer identity. */
    showToast: (text) => set((state) => ({ toast: String(text || ""), toastId: state.toastId + 1 })),
    /** Clears a visible toast; an already-empty toast is a no-op. */
    clearToast: () => {
      if (!get().toast) return;
      set({ toast: "" });
    },
  };
}
