// Renders the preset grid view for browsing and launching presets.

import type { CSSProperties } from "react";
import FallbackImage from "../../../shared/components/FallbackImage";
import { useOptionalWorkbenchRuntime, useOptionalWorkbenchStore } from "../../WorkbenchContext";
import type { WorkbenchActions } from "../../WorkbenchFacade";
import type { PresetGridModel } from "../../view-models";

const SEARCH =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/></svg>';

interface PresetGridViewProps {
  grid?: PresetGridModel;
  actions?: Partial<WorkbenchActions>;
}

/** Returns the preset grid view. */
export default function PresetGridView(props: PresetGridViewProps = {}) {
  const context = useOptionalWorkbenchRuntime();
  const storedGrid = useOptionalWorkbenchStore((state) => state.presetGrid);
  const grid = props.grid || storedGrid;
  const act: Partial<WorkbenchActions> = props.actions || context?.actions || {};
  if (!grid) return <div className="waiting">Reading the presets…</div>;
  const preset = grid.preset;
  return (
    <div className="pv">
      <div className={grid.mainClass}>
        <div className="sltabs" hidden={grid.tabsHidden}>
          {grid.tabs.map((tab) => (
            <button
              key={tab.index}
              className={tab.on ? "on" : ""}
              title={tab.title}
              onClick={() => act.lookAtSetlist?.(tab.index)}
            >
              {tab.label}
              {tab.loaded ? <i title="The loaded preset is here" /> : null}
            </button>
          ))}
        </div>
        <div className="head">
          <span className="setname" hidden={grid.setnameHidden}>
            {grid.setname}
          </span>
          <label className="search">
            <span style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: SEARCH }} />
            <input
              type="search"
              placeholder="Search presets"
              aria-label="Search presets"
              spellCheck={false}
              value={grid.query}
              onChange={(event) => act.gridQuery?.(event.target.value)}
            />
          </label>
          <button
            className="btn"
            title="Hide the presets still called New Preset"
            aria-pressed={grid.hideBlank}
            onClick={() => act.gridHideBlank?.()}
          >
            Hide empty
          </button>
          <span className="sp" style={{ flex: 1 }} />
          <span className="note2 count">{grid.countText}</span>
        </div>
        <div className="elsewhere" hidden={!grid.strip}>
          {grid.strip ? (
            <>
              <span>
                You are looking at <b>{grid.strip.lookedAtName}</b>. Still loaded: <b>{grid.strip.loadedName}</b> in{" "}
                {grid.strip.loadedSetlistName}. Nothing changes until you click a preset.
              </span>
              <span className="sp" />
              <button className="btn sm" onClick={() => act.lookAtSetlist?.(grid.strip?.backIndex ?? 0)}>
                {grid.strip.backLabel}
              </button>
            </>
          ) : null}
        </div>
        <div className="banks">
          {grid.banks.map((bank, bankIndex) => (
            <div key={bankIndex} className="bank">
              {bank.map((card) => (
                <button
                  key={card.number}
                  className={"pc" + (card.blank ? " blank" : "") + (card.on ? " on" : "") + (card.hit ? " hit" : "")}
                  style={card.dim ? { opacity: 0.3 } : undefined}
                  title={card.title}
                  onClick={() => act.gridPreset?.(card.number)}
                >
                  <small className="num">{card.number3}</small>
                  <b>{card.name}</b>
                  <span
                    className={"pin" + (card.pinned ? "" : " off")}
                    title={card.pinTitle}
                    onClick={(event) => {
                      event.stopPropagation();
                      act.gridPin?.(card.number);
                    }}
                    dangerouslySetInnerHTML={{ __html: grid.starIcon }}
                  />
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
      <aside className="pd">
        {preset ? (
          <>
            <div>
              <h5>Loaded now{preset.setlistName ? " · " + preset.setlistName : ""}</h5>
              <h3>
                <b className="num">{preset.number}</b>
                <span>{preset.name}</span>
                {preset.changed ? <u title="Changed, and not saved to the Floor" /> : null}
              </h3>
            </div>
            {preset.paths.map((path) => (
              <div key={path.dsp} className="mini">
                <small>Path {path.dsp + 1}</small>
                {path.blocks.map((block) => (
                  <button
                    key={block.id}
                    className={(block.off ? "off " : "") + (block.on ? "on " : "") + (block.target ? "tgt" : "")}
                    style={{ "--c": block.tint.join(" ") } as CSSProperties}
                    title={
                      block.title +
                      (block.target ? " (the preview plays on this block)" : "") +
                      ": back to the chain with this block"
                    }
                    onClick={() => act.gridMini?.(block.dsp, block.id)}
                  >
                    <FallbackImage urls={block.images} small alt="" />
                  </button>
                ))}
                {!path.blocks.length ? <span className="note2">Empty</span> : null}
              </div>
            ))}
            <div className="dsps">
              {preset.meters.map((meter, index) => (
                <span key={index}>
                  DSP {index + 1} ·{" "}
                  <b className="num" style={{ color: "var(--ink)" }}>
                    {meter.share === null ? "—" : meter.share + "%"}
                  </b>
                  <u>
                    <i style={{ width: meter.width + "%" }} />
                  </u>
                </span>
              ))}
            </div>
            {preset.snapshots.length ? (
              <div style={{ display: "grid", gap: 7 }}>
                <h5>Snapshots</h5>
                <div className="snl">
                  {preset.snapshots.map((snapshot) => (
                    <span key={snapshot.index} className={snapshot.on ? "on" : ""}>
                      <b className="num">{snapshot.index + 1}</b>
                      <span>{snapshot.name}</span>
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="acts">
              <button
                className="btn pri wide"
                title="Save the preset to the Floor (HX Edit's Save Preset, Ctrl+S)"
                onClick={() => act.gridSave?.()}
              >
                Save
              </button>
              <button
                className="btn"
                title={
                  preset.pinned ? "Take it off the top of the preset lists" : "Keep it at the top of the preset lists"
                }
                onClick={() => act.gridCurrentPin?.()}
              >
                <span style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: preset.pinIcon }} />
                {preset.pinned ? "Unpin" : "Pin"}
              </button>
              <button
                className="btn"
                title="Save this preset to a file (HX Edit's File > Export Preset)"
                onClick={() => act.gridExport?.("preset")}
              >
                Export preset…
              </button>
              <button
                className="btn"
                title="Save the whole setlist to a file (HX Edit's File > Export Setlist)"
                onClick={() => act.gridExport?.("setlist")}
              >
                Export setlist…
              </button>
            </div>
            <span className="note2">
              Click a preset to load it. A star pins it: pinned presets sit at the top of the list under the preset’s
              name and of the Presets drawer.
            </span>
          </>
        ) : (
          <span className="note2">Waiting for a preset from HX Edit.</span>
        )}
      </aside>
    </div>
  );
}
