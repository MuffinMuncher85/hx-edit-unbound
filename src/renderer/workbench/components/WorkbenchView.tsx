// Switches the Workbench center pane between full, half, and empty views based on UI state.

import { Fragment } from "react";
import type { ReactNode } from "react";
import { useWorkbench } from "../WorkbenchContext";
import FallbackImage from "../../shared/components/FallbackImage";
import PresetGridView from "./views/PresetGridView";
import FloorLookView from "./views/FloorLookView";
import LevelsView from "./views/LevelsView";
import LibraryView from "./views/LibraryView";
import Tone3000View from "./views/Tone3000View";
import type { LevelsViewModel, LookViewModel, PresetGridModel, ToneStatus, ToneTrayModel } from "../view-models";
import type { LibraryViewModel } from "./views/library/libraryTypes";

const boot =
  typeof window !== "undefined" ? window.__HX_BOOT__ || { demo: false, live: false } : { demo: false, live: false };

/** Implements the `Waiting` helper in the workbench view module. */
function Waiting({ children }: { children?: ReactNode }) {
  return <div className="waiting">{children}</div>;
}

/** Returns the workbench view. */
export default function WorkbenchView() {
  const { ui, actions, ask, confirm, tone } = useWorkbench();
  const header = ui.viewHeader;
  const act = actions;
  const full = (ui.view && ui.view.full) || "";
  let view: ReactNode = null;
  if (full === "presets") {
    const grid = ui.presetGrid as PresetGridModel | null;
    view = grid ? <PresetGridView grid={grid} actions={act} /> : <Waiting>Reading the presets…</Waiting>;
  } else if (full === "look") {
    const look = ui.lookView as LookViewModel | null;
    view = look ? <FloorLookView data={look} actions={act} /> : <Waiting>Reading the looks…</Waiting>;
  } else if (full === "level") {
    const levels = ui.levelsView as LevelsViewModel | null;
    view = levels ? <LevelsView data={levels} actions={act} /> : <Waiting>Opening Levels…</Waiting>;
  } else if (full === "library") {
    const library = ui.libraryView as LibraryViewModel | null;
    view = library ? (
      <LibraryView data={library} actions={act} ask={ask} confirm={confirm} />
    ) : (
      <Waiting>Reading the library…</Waiting>
    );
  } else if (full === "tone")
    view = (
      <Tone3000View
        tone={(tone || {}) as ToneStatus}
        ask={ask}
        demo={!!boot.demo}
        actions={act}
        onOpenLibrary={() => act.setView("open", "library")}
        tray={ui.toneView as ToneTrayModel | null}
      />
    );
  return (
    <section className="vw" id="vw" hidden={!header}>
      <header className="vhead" id="vhead">
        {header ? (
          <>
            <h2>{header.title}</h2>
            <span className="sub">{header.sub}</span>
            <span className="sp" />
            <div className="mini">
              {(ui.mini || []).map((row) => (
                <Fragment key={row.dsp}>
                  <small>Path {row.dsp + 1}</small>
                  {row.blocks.map((block) => (
                    <button
                      key={block.block.id}
                      className={(block.enabled ? "" : "off") + (block.on ? " on" : "") + (block.tgt ? " tgt" : "")}
                      style={{ "--c": block.tint.join(" ") } as React.CSSProperties}
                      title={
                        block.name +
                        (block.tgt ? " (the preview plays on this block)" : "") +
                        ": back to the chain with this block"
                      }
                      onClick={() => act.miniSelect(block.block)}
                    >
                      <FallbackImage urls={block.pictures} small alt="" />
                    </button>
                  ))}
                </Fragment>
              ))}
            </div>
            {header.canShrink ? (
              <button className="btn" onClick={() => act.setView("shrink")}>
                <span style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: header.shrinkIcon }} />
                {header.shrinkWords}
              </button>
            ) : null}
            <button className="btn" onClick={() => act.setView("back")} title="Back to the chain (Esc)">
              <span style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: header.backIcon }} />
              Back to the chain
            </button>
          </>
        ) : null}
      </header>
      <div className="vbody" id="vbody">
        {view}
      </div>
    </section>
  );
}
