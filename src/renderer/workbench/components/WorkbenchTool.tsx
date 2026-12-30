// Lower-half tool area that selects between the level, look, and other tool cards and full views.

import { traceRender } from "../../shared/dev/renderTrace";
import { useWorkbenchRuntime, useWorkbenchStore } from "../WorkbenchContext";
import type { WorkbenchActions } from "../WorkbenchFacade";
import type { ToolCardModel } from "../models";
import FallbackImage from "../../shared/components/FallbackImage";
import FloorLookView from "./views/FloorLookView";
import LevelsView from "./views/LevelsView";

/** Implements the `Buttons` helper in the workbench tool module. */
function Buttons({ data, actions }: { data: ToolCardModel; actions: WorkbenchActions }) {
  return (
    <div className="btnrow">
      <button className="btn" onClick={() => actions.setView("expand", data.half)}>
        ⤢ Full view
      </button>
      <button className="btn" title="Close (Esc)" onClick={() => actions.setView("close", data.half)}>
        ✕ Close
      </button>
    </div>
  );
}

/** Implements the `LookCard` helper in the workbench tool module. */
function LookCard({ data, actions }: { data: ToolCardModel; actions: WorkbenchActions }) {
  const look = data.look;
  if (!look) return <ToolCard data={data} actions={actions} />;
  return (
    <>
      <h5 className="flhead">
        <span>Floor look</span>
        <span>{data.demo ? "Visible in this demo" : "On the Floor and in Focus Mode"}</span>
      </h5>
      <div className="flstage" style={{ backgroundImage: look.stage.background }}>
        {look.stage.pictureUrls.length ? <FallbackImage urls={look.stage.pictureUrls} alt="" /> : null}
        <div className="cap">
          <b>{look.stage.title}</b>
          <small>{look.stage.sub}</small>
        </div>
      </div>
      <span className="hint">Click a block in the chain to see it here on its scene.</span>
      <Buttons data={data} actions={actions} />
    </>
  );
}

/** Implements the `ToolCard` helper in the workbench tool module. */
function ToolCard({ data, actions }: { data: ToolCardModel; actions: WorkbenchActions }) {
  return (
    <>
      <div
        className="bigicon"
        style={{ width: 64, height: 64, margin: "10px auto 4px" }}
        dangerouslySetInnerHTML={{ __html: data.icon || "" }}
      />
      <div>
        <h4>{data.title}</h4>
        <p>{data.line}</p>
      </div>
      <span className="hint">{data.hint}</span>
      <Buttons data={data} actions={actions} />
    </>
  );
}

/** Implements the `WorkbenchTool` helper in the workbench tool module. */
export default function WorkbenchTool() {
  traceRender("WorkbenchTool");
  const { actions } = useWorkbenchRuntime();
  const tool = useWorkbenchStore((state) => state.tool);
  const half = useWorkbenchStore((state) => state.view?.half);
  const lookView = useWorkbenchStore((state) => state.lookView);
  const levelsView = useWorkbenchStore((state) => state.levelsView);
  return (
    <section
      className={"tool" + (tool && tool.half === "look" ? " look" : "")}
      id="tool"
      aria-label="A tool under the chain"
      hidden={!tool}
    >
      <div className="card" id="toolCard">
        {tool ? (
          tool.look ? (
            <LookCard data={tool} actions={actions} />
          ) : (
            <ToolCard data={tool} actions={actions} />
          )
        ) : null}
      </div>
      <div className="tbody" id="toolBody">
        {half === "look" && lookView ? <FloorLookView data={lookView} actions={actions} half /> : null}
        {half === "level" && levelsView ? <LevelsView data={levelsView} actions={actions} /> : null}
      </div>
    </section>
  );
}
