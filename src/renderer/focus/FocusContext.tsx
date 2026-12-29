// React context, reducer, and hooks that own Focus Mode UI state and dispatch typed actions to the session bridge.

import { createContext, useCallback, useContext, useEffect, useMemo, useReducer } from "react";
import type { Dispatch, ReactNode } from "react";
import { useHostBridge } from "../shared/host/useHostBridge";
import type { HostBridge } from "../shared/host/useHostBridge";
import type { ServerMessage } from "../../shared/protocol/messages";
import type { FocusAction, FocusCatalog, FocusDspItem, FocusLookState, FocusPresetState, FocusUiState } from "./models";

const FocusContext = createContext<FocusContextValue | null>(null);

const initialState: FocusUiState = {
  catalog: null,
  state: null,
  dsp: null,
  look: null,
  floor: null,
  picking: null,
  pickedKind: "",
  pickerQuery: "",
  lookOpen: false,
  lookTab: "block",
  lookPart: "scene",
  lookKind: null,
  lookFind: "",
  floorPreview: true,
  visible: !(typeof window !== "undefined" && (window.hxApi || window.hxWebview)),
  toast: "",
  toastId: 0,
};

interface FocusMessage {
  type?: string;
  catalog?: FocusCatalog;
  state?: FocusPresetState;
  dsp?: FocusDspItem[] | null;
  look?: FocusLookState | null;
  floor?: Record<string, unknown> | null;
  text?: unknown;
  shown?: boolean;
}

/** Implements the `reducer` helper in the focus context module. */
function reducer(state: FocusUiState, action: FocusAction): FocusUiState {
  switch (action.type) {
    case "message": {
      const message = action["message"] as FocusMessage | null | undefined;
      if (!message || typeof message !== "object") return state;
      switch (message.type) {
        case "catalog":
          return { ...state, catalog: (message.catalog as FocusCatalog | undefined) || null };
        case "state":
          return { ...state, state: message.state || null };
        case "dsp":
          return { ...state, dsp: (message.dsp as FocusDspItem[] | undefined) || null };
        case "look":
          return { ...state, look: message.look || null };
        case "floor":
          return { ...state, floor: message.floor || null };
        case "notice":
          return { ...state, toast: String(message.text || ""), toastId: state.toastId + 1 };
        case "shown":
          return message.shown === true
            ? { ...state, visible: true }
            : { ...state, visible: false, picking: null, lookOpen: false, toast: "", toastId: state.toastId + 1 };
        default:
          return state;
      }
    }
    case "open-picker":
      return {
        ...state,
        picking: String(action["kind"] || ""),
        pickedKind: String(action["pickedKind"] || ""),
        pickerQuery: "",
      };
    case "close-picker":
      return state.picking ? { ...state, picking: null } : state;
    case "picker-kind":
      return { ...state, pickedKind: String(action["kind"] || ""), pickerQuery: "" };
    case "picker-query":
      return { ...state, pickerQuery: String(action["query"] || "") };
    case "open-look":
      return {
        ...state,
        lookOpen: true,
        picking: null,
        lookTab: String(action["tab"] || "preset"),
        lookPart: "scene",
        lookFind: "",
        lookKind: null,
      };
    case "close-look":
      return state.lookOpen ? { ...state, lookOpen: false } : state;
    case "look-tab":
      return { ...state, lookTab: String(action["tab"] || ""), lookKind: null };
    case "look-part":
      return { ...state, lookPart: String(action["part"] || "scene") };
    case "look-kind":
      return { ...state, lookKind: (action["kind"] as string | null) ?? null };
    case "look-find":
      return { ...state, lookFind: String(action["text"] || "") };
    case "floor-preview":
      return { ...state, floorPreview: action["on"] === true };
    case "toast":
      return { ...state, toast: String(action["text"] || ""), toastId: state.toastId + 1 };
    case "clear-toast":
      return state.toast ? { ...state, toast: "" } : state;
    default:
      return state;
  }
}

export interface FocusContextValue extends FocusUiState {
  dispatch: Dispatch<FocusAction>;
  ask: HostBridge["ask"];
  state: FocusPresetState | null;
}

/** Implements the `FocusProvider` helper in the focus context module. */
export function FocusProvider({ children }: { children?: ReactNode }) {
  const bridge = useHostBridge();
  const [state, dispatch] = useReducer(reducer, initialState);
  const receive = useCallback((message: ServerMessage) => dispatch({ type: "message", message }), []);
  useEffect(() => bridge.setReceiver(receive), [bridge, receive]);
  useEffect(() => {
    if (!state.toast) return undefined;
    const timer = setTimeout(() => dispatch({ type: "clear-toast" }), 6000);
    return () => clearTimeout(timer);
  }, [state.toast, state.toastId]);
  const value = useMemo<FocusContextValue>(() => ({ ...state, dispatch, ask: bridge.ask }), [state, bridge]);
  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>;
}

/** Provides the React hook state and behavior for focus. */
export function useFocus(): FocusContextValue {
  const value = useContext(FocusContext);
  if (!value) throw new Error("useFocus must be used inside FocusProvider");
  return value;
}
