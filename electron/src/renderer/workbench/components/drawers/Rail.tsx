// Renders the Workbench left tool rail and routes tool selections to actions.

import { traceRender } from "../../../shared/dev/renderTrace";
import { useWorkbenchRuntime, useWorkbenchStore } from "../../WorkbenchContext";
import type { RailButtonModel, ViewFrame } from "../../models";
import { classicEditorReturn } from "../../services/LayoutViewRailModels";

/** Implements the `RailButton` helper in the rail module. */
function RailButton({ item, onSelect }: { item: RailButtonModel; onSelect: (name: string) => void }) {
  return (
    <button
      className={item.cls || undefined}
      title={item.title}
      aria-pressed={!!item.on}
      onClick={() => onSelect(item.name || "")}
    >
      <span style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: item.icon || "" }} />
      {item.words}
    </button>
  );
}

/** Returns from a Classic+ tool pane to the chain without touching the preset sidebar. */
function EditorReturn({ view, onBack }: { view: ViewFrame | null; onBack: (tool: string) => void }) {
  const tool = classicEditorReturn(view);
  if (!tool) return null;
  return (
    <button
      className="btn"
      disabled={!tool}
      title="Return from the tool to the chain"
      onClick={() => tool && onBack(tool)}
    >
      Editor
    </button>
  );
}

// The side rail and, in Classic+, its Tools box. The view models are produced by the runtime's
// rail logic (workbenchRailOn); selection is sent back through the runtime actions ref.
export default function Rail() {
  traceRender("Rail");
  const { actions } = useWorkbenchRuntime();
  const rail = useWorkbenchStore((state) => state.rail);
  const view = useWorkbenchStore((state) => state.view);
  const data = rail || { ariaLabel: "Library", hidden: true, items: [], tools: [], toolboxImplicit: true };
  /** Implements the `select` operation. */
  const select = (name: string): void => actions.setView("rail", name);
  /** Renders the item. */
  const renderItem = (item: RailButtonModel, index: number) =>
    item.sep ? (
      <div key={"sep" + index} className="sep" />
    ) : (
      <RailButton key={item.name || index} item={item} onSelect={select} />
    );
  return (
    <>
      <nav className="rail" id="rail" aria-label={data.ariaLabel || "Library"}>
        {(data.items || data.rail || []).map(renderItem)}
      </nav>
      <div className="toolbox" id="toolbox" aria-label="Tools" hidden={data.hidden !== false}>
        {data.tools ? <h3>Tools</h3> : null}
        {data.tools ? <EditorReturn view={view} onBack={(tool) => actions.setView("close", tool)} /> : null}
        {(data.tools || []).map(renderItem)}
      </div>
    </>
  );
}
