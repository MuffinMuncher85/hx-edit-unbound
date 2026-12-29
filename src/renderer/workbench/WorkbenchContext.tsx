import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef } from "react";
import type { Dispatch, ReactNode } from "react";
import type { HostBridge } from "../shared/host/useHostBridge";
import { useHostBridge } from "../shared/host/useHostBridge";
import type { ServerMessage } from "../../shared/protocol/messages";
import { startWorkbenchEngine } from "./WorkbenchFacade";
import type { WorkbenchActions } from "./WorkbenchFacade";
import { ServerSnapshotStore } from "./services/ServerSnapshotStore";
import type { ServerSnapshot } from "./services/ServerSnapshotStore";
import type { WorkbenchUiState, UiAction } from "./models";

const WorkbenchContext = createContext<WorkbenchContextValue | null>(null);

const initial: WorkbenchState = {
  serverVersion: 0,
  ui: {
    toast: "",
    sticky: "",
    firmwareDismissed: "",
    confirm: null,
    rename: null,
    picker: null,
    pendingPick: null,
    drawer: null,
    view: null,
    rail: null,
    picturePicker: null,
    snapshots: null,
    snapshotRename: null,
    viewHeader: null,
    presetBar: null,
    presetRename: null,
    presetList: null,
    presetListOpen: false,
    appMenu: null,
    transport: null,
    presetGrid: null,
    presetDrawer: null,
    stage: null,
    tool: null,
    mini: null,
    leave: null,
    tunerOpen: false,
    toneOpenError: null,
    libraryDrag: null,
    board: null,
    inspector: null,
    lookView: null,
    levelsView: null,
    libraryView: null,
    toneView: null,
  },
};

type Patch = Partial<WorkbenchUiState>;
type UiPatch = (action: UiAction, state: WorkbenchState) => Patch;

const UI_PATCH: Record<string, UiPatch> = {
  ui: (action) => action.patch || {},
  toast: (action) => ({ toast: String(action["text"] || ""), confirm: null }),
  "clear-toast": (_action, state) => (state.ui.toast ? { toast: "" } : {}),
  sticky: (action) => ({ sticky: String(action["text"] || "") }),
  "firmware-dismiss": (action) => ({ firmwareDismissed: String(action["text"] || "") }),
  confirm: (action) => ({ confirm: (action["confirm"] as WorkbenchUiState["confirm"]) || null }),
  rename: (action) => ({ rename: action["rename"] || null }),
  picker: (action) => ({ picker: (action["picker"] as WorkbenchUiState["picker"]) || null }),
  "pending-pick": (action) => ({ pendingPick: (action["pendingPick"] as WorkbenchUiState["pendingPick"]) || null }),
  drawer: (action) => ({ drawer: (action["drawer"] as WorkbenchUiState["drawer"]) || null }),
  view: (action) => ({ view: (action["view"] as WorkbenchUiState["view"]) || null }),
  rail: (action) => ({ rail: (action["rail"] as WorkbenchUiState["rail"]) || null }),
  "picture-picker": (action) => ({ picturePicker: (action["row"] as WorkbenchUiState["picturePicker"]) || null }),
  snapshots: (action) => ({ snapshots: (action["snapshots"] as WorkbenchUiState["snapshots"]) || null }),
  "snapshot-rename": (action) => ({ snapshotRename: (action["rename"] as WorkbenchUiState["snapshotRename"]) || null }),
  "view-header": (action) => ({ viewHeader: (action["header"] as WorkbenchUiState["viewHeader"]) || null }),
  "preset-bar": (action) => ({ presetBar: (action["bar"] as WorkbenchUiState["presetBar"]) || null }),
  "preset-rename": (action) => ({ presetRename: (action["rename"] as WorkbenchUiState["presetRename"]) || null }),
  "preset-list": (action) => ({ presetList: (action["list"] as WorkbenchUiState["presetList"]) || null }),
  "preset-list-open": (action) => ({ presetListOpen: !!action["open"] }),
  "app-menu": (action) => ({ appMenu: (action["menu"] as WorkbenchUiState["appMenu"]) || null }),
  transport: (action) => ({ transport: (action["transport"] as WorkbenchUiState["transport"]) || null }),
  "preset-grid": (action) => ({ presetGrid: action["grid"] || null }),
  "preset-drawer": (action) => ({ presetDrawer: (action["drawer"] as WorkbenchUiState["presetDrawer"]) || null }),
  stage: (action) => ({ stage: (action["stage"] as WorkbenchUiState["stage"]) || null }),
  "tuner-toggle": (_action, state) => ({ tunerOpen: !state.ui.tunerOpen }),
};

interface WorkbenchState {
  serverVersion: number;
  ui: WorkbenchUiState;
}

function reducer(state: WorkbenchState, action: UiAction): WorkbenchState {
  if (action.type === "server-changed") return { ...state, serverVersion: state.serverVersion + 1 };
  const patch = UI_PATCH[action.type]?.(action, state);
  return patch ? { ...state, ui: { ...state.ui, ...patch } } : state;
}

export interface WorkbenchContextValue extends ServerSnapshot {
  server: ServerSnapshot;
  ui: WorkbenchUiState;
  dispatch: Dispatch<UiAction>;
  ask: HostBridge["ask"];
  bridge: HostBridge;
  onServerMessage: (message: ServerMessage) => void;
  confirm: (message: string, okLabel?: string, withInput?: boolean | string) => Promise<unknown>;
  answerConfirm: (id: number, answer: unknown) => void;
  actions: WorkbenchActions;
}

export function WorkbenchProvider({ children }: { children?: ReactNode }) {
  const bridge = useHostBridge();
  const [state, dispatch] = useReducer(reducer, initial);
  const storeRef = useRef<ServerSnapshotStore | null>(null);
  if (!storeRef.current)
    storeRef.current = new ServerSnapshotStore({
      visible: typeof window === "undefined" || !(window.hxApi || window.hxWebview),
    });
  const store = storeRef.current;
  useEffect(() => store.subscribe(() => dispatch({ type: "server-changed" })), [store, dispatch]);
  const onServerMessage = useCallback(
    (message: ServerMessage) => {
      store.applyMessage(message);
      if (message && typeof message === "object" && message.type === "notice") {
        dispatch({ type: "toast", text: String(message.text || "") });
      }
    },
    [store],
  );
  const confirmSeq = useRef(0);
  const confirmResolvers = useRef(new Map<number, (answer: unknown) => void>());
  const actions = useRef<WorkbenchActions>({} as WorkbenchActions).current;
  const confirm = useCallback(
    (message: string, okLabel?: string, withInput?: boolean | string) =>
      new Promise<unknown>((resolve) => {
        const id = ++confirmSeq.current;
        confirmResolvers.current.set(id, resolve);
        dispatch({
          type: "confirm",
          confirm: {
            id,
            message: String(message || ""),
            okLabel: String(okLabel || "OK"),
            withInput: withInput !== undefined,
            initial: typeof withInput === "string" ? withInput : "",
          },
        });
      }),
    [],
  );
  const answerConfirm = useCallback((id: number, answer: unknown) => {
    const resolve = confirmResolvers.current.get(id);
    confirmResolvers.current.delete(id);
    dispatch({ type: "confirm", confirm: null });
    if (resolve) resolve(answer);
  }, []);
  const engineStarted = useRef(false);
  useEffect(() => {
    if (engineStarted.current) return;
    engineStarted.current = true;
    startWorkbenchEngine(
      bridge,
      onServerMessage,
      (action) => dispatch(action as UiAction),
      confirm,
      actions,
      store.current,
    );
  }, [bridge, onServerMessage, dispatch, confirm, actions, store]);
  const overlayOpen = !!(state.ui.confirm || state.ui.leave || state.ui.picturePicker || state.ui.sticky);
  useEffect(() => {
    actions.setOverlayOpen?.(overlayOpen);
  }, [overlayOpen, actions]);
  useEffect(() => {
    if (!state.ui.toast) return undefined;
    const timer = setTimeout(() => dispatch({ type: "clear-toast" }), 6000);
    return () => clearTimeout(timer);
  }, [state.ui.toast]);
  const server = store.current;
  const value = useMemo<WorkbenchContextValue>(
    () => ({
      ...server,
      server,
      ui: state.ui,
      dispatch,
      ask: bridge.ask,
      bridge,
      onServerMessage,
      confirm,
      answerConfirm,
      actions,
    }),
    [state, dispatch, bridge, onServerMessage, confirm, answerConfirm, actions, server],
  );
  return <WorkbenchContext.Provider value={value}>{children}</WorkbenchContext.Provider>;
}

export function useWorkbench(): WorkbenchContextValue {
  const value = useContext(WorkbenchContext);
  if (!value) throw new Error("useWorkbench must be used inside WorkbenchProvider");
  return value;
}

export function useOptionalWorkbench(): WorkbenchContextValue | null {
  return useContext(WorkbenchContext);
}
