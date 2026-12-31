// The Workbench's NAM library view: the shell that owns the dialog state and renders the captures or slots tab.

import { Component, useEffect, useRef, useState } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { useOptionalWorkbenchRuntime, useOptionalWorkbenchStore } from "../../WorkbenchContext";
import type { WorkbenchActions } from "../../WorkbenchFacade";
import type {
  LibraryAsk,
  LibraryConfirm,
  LibraryDialogRow,
  LibraryDialogState,
  LibraryExpandedModel,
  LibraryFloorStatus,
  LibraryResolvedModel,
  LibraryViewModel,
} from "./library/libraryTypes";
import { LibraryDialogHost } from "./library/LibraryDialogs";
import LibraryCapturesTab from "./library/LibraryCapturesTab";
import LibrarySlotsTab from "./library/LibrarySlotsTab";

export interface LibraryViewProps {
  data?: LibraryViewModel;
  actions?: Partial<WorkbenchActions>;
  ask?: LibraryAsk;
  confirm?: LibraryConfirm;
}

/** Implements the `LibraryViewContent` helper in the library view module. */
function LibraryViewContent({ data, actions, ask, confirm }: LibraryViewProps = {}) {
  const context = useOptionalWorkbenchRuntime();
  const storedLibrary = useOptionalWorkbenchStore((state) => state.libraryView);
  const act: Partial<WorkbenchActions> = actions || context?.actions || {};
  const send: LibraryAsk = ask || context?.ask || (act.libAsk ? (name, value) => act.libAsk?.(name, value) : () => {});
  const askConfirm: LibraryConfirm = confirm || context?.confirm || (() => Promise.resolve(false));
  const [dialog, setDialog] = useState<LibraryDialogState | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const toolsSeen = useRef(0);
  const asked128 = useRef("");
  const contextView = storedLibrary;
  const modelData = data || contextView;
  const expanded: LibraryExpandedModel | null = modelData ? { ...modelData, ask: send, confirm: askConfirm } : null;
  const fs: LibraryFloorStatus = (expanded && expanded.floorStatus) || {};

  const toolsAsk = fs.tools && fs.tools.ask;
  useEffect(() => {
    if (toolsAsk && toolsAsk.n !== toolsSeen.current) {
      toolsSeen.current = toolsAsk.n;
      setDialog({ kind: "tools", what: toolsAsk.do });
    }
  }, [toolsAsk]);
  useEffect(() => {
    const taken = Array.isArray(fs.replace) ? fs.replace : [];
    const first = taken[0];
    if (taken.length === 1 && first && first[0] === 128 && !fs.busy) {
      const name = String(first[1] || "something");
      if (asked128.current !== name) {
        asked128.current = name;
        const timer = setTimeout(() => setDialog({ kind: "replace128", name }), 0);
        return () => clearTimeout(timer);
      }
    } else if (!taken.length) asked128.current = "";
    return undefined;
  }, [fs.replace, fs.busy]);

  if (!expanded) return <div className="waiting">Reading the library…</div>;
  const { state, catalog, tab } = expanded;
  if (!catalog || !state) return <div className="waiting">Reading the library…</div>;
  const resolved: LibraryResolvedModel = { ...expanded, state, catalog };
  /** Opens the dialog. */
  const openDialog = (options: LibraryDialogState): void => setDialog(options);
  /** Closes the dialog. */
  const closeDialog = (): void => setDialog(null);
  /** Implements the `doClear` helper in the library view module. */
  const doClear = async (rows: LibraryDialogRow[]): Promise<void> => {
    closeDialog();
    if (await act.libClear?.(rows.map((row) => row.slot))) act.libSet?.({ checked: [] });
  };
  return (
    <>
      {tab === "slots" ? (
        <LibrarySlotsTab model={resolved} act={act} openDialog={openDialog} />
      ) : (
        <LibraryCapturesTab
          model={resolved}
          act={act}
          send={send}
          askConfirm={askConfirm}
          menuOpen={menuOpen}
          onMenuOpen={setMenuOpen}
          openDialog={openDialog}
        />
      )}
      <LibraryDialogHost dialog={dialog} fs={fs} onClose={closeDialog} onClearRows={doClear} onAsk={send} />
    </>
  );
}

class LibraryErrorBoundary extends Component<{ children?: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };
  /** Returns the derived state from error. */
  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }
  /** Implements the `componentDidCatch` helper in the library view module. */
  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Library view failed", error, info.componentStack);
  }
  /** Implements the `render` operation. */
  override render(): ReactNode {
    return this.state.error ? <div className="waiting">The library view could not be shown.</div> : this.props.children;
  }
}

/** Returns the library view. */
export default function LibraryView(props: LibraryViewProps = {}) {
  return (
    <LibraryErrorBoundary>
      <LibraryViewContent {...props} />
    </LibraryErrorBoundary>
  );
}
