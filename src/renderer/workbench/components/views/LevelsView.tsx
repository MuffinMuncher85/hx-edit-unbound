// Renders the Levels workflow view, including its controls, results, and status.

import { useEffect, useState } from "react";
import { useOptionalWorkbenchRuntime, useOptionalWorkbenchStore } from "../../WorkbenchContext";
import type { WorkbenchActions } from "../../WorkbenchFacade";
import type { LevelsOption, LevelsViewModel } from "../../view-models";
import { LevelsAxis, LevelsOffsetStepper, LevelsProgress, LevelsRowTrack, LevelsSeg } from "./LevelsControls";

interface LevelsViewProps {
  data?: LevelsViewModel;
  actions?: Partial<WorkbenchActions>;
}

/** Returns the levels view. */
export default function LevelsView({ data, actions }: LevelsViewProps = {}) {
  const context = useOptionalWorkbenchRuntime();
  const storedLevels = useOptionalWorkbenchStore((state) => state.levelsView);
  const model = data || storedLevels;
  const act: Partial<WorkbenchActions> = actions || context?.actions || {};
  const [custom, setCustom] = useState(model ? String(model.custom ?? "") : "");
  const [from, setFrom] = useState(model ? String(model.rangeFrom ?? "") : "");
  const [to, setTo] = useState(model ? String(model.rangeTo ?? "") : "");
  useEffect(() => {
    if (model) setCustom(String(model.custom ?? ""));
  }, [model && model.custom]);
  useEffect(() => {
    if (model) setFrom(String(model.rangeFrom ?? ""));
  }, [model && model.rangeFrom]);
  useEffect(() => {
    if (model) setTo(String(model.rangeTo ?? ""));
  }, [model && model.rangeTo]);
  if (!model) return null;
  const half = !model.full;
  if (model.waiting)
    return (
      <div className={"lvl" + (half ? " half" : "")}>
        <div className="waiting">{model.waiting}</div>
      </div>
    );
  const currentScope = model.scope;
  const scopeOptions: LevelsOption[] = [
    { value: "current", label: "This preset" },
    { value: "range", label: "A range" },
  ];
  const snapshotOptions: LevelsOption[] = [
    { value: "all", label: "All in use" },
    { value: "4", label: "1 to 4" },
    { value: "1", label: "1 only" },
  ];
  const metricOptions: LevelsOption[] = [
    { value: "lufs", label: "LUFS · how loud it sounds" },
    { value: "peak", label: "Peak" },
  ];
  return (
    <div className={"lvl" + (half ? " half" : "")}>
      {!half ? (
        <aside className="ls">
          <div className="sg">
            <h5>Presets to scan</h5>
            <LevelsSeg
              options={scopeOptions}
              value={currentScope}
              disabled={model.running}
              onChange={(value) => act.levelScope?.(value)}
            />
            <div className="line" hidden={model.rangeHidden}>
              <input
                className="numbox"
                value={from}
                disabled={model.running}
                onChange={(event) => setFrom(event.target.value)}
                onBlur={() => act.levelRange?.("from", from)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                }}
              />
              <span className="note2">to</span>
              <input
                className="numbox"
                value={to}
                disabled={model.running}
                onChange={(event) => setTo(event.target.value)}
                onBlur={() => act.levelRange?.("to", to)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                }}
              />
              <span className="note2">{model.setlistLabel}</span>
            </div>
          </div>
          <div className="sg">
            <h5>Snapshots</h5>
            <LevelsSeg
              options={snapshotOptions}
              value={model.snapshots}
              disabled={model.running}
              title="All: every snapshot of each preset, so nothing is missed. 1 to 4: if you only use the first four. 1 only: presets that do not use snapshots."
              onChange={(value) => act.levelPref?.("snapshots", value)}
            />
          </div>
          <div className="sg">
            <h5>What plays through them</h5>
            <select
              className="lvpick"
              disabled={model.running}
              value={model.signal}
              onChange={(event) => act.levelPref?.("signal", event.target.value)}
            >
              {!model.guitars.length ? (
                <option value="" disabled>
                  No guitar recorded yet
                </option>
              ) : null}
              {model.guitars.map((guitar) => (
                <option key={guitar.id} value={guitar.id}>
                  {guitar.name}
                </option>
              ))}
              <option value="nam" disabled={!model.namAvailable}>
                {model.namAvailable ? "NAM input file" : "NAM input file (not found)"}
              </option>
            </select>
            <div className="line">
              <button
                className={"btn" + (model.recordPrimary ? " pri" : "")}
                hidden={model.recordHidden}
                disabled={model.recordDisabled}
                onClick={() => act.levelRecordCurrent?.()}
              >
                {model.recordLabel}
              </button>
              <button
                className="btn"
                hidden={!model.removeVisible}
                disabled={model.removeDisabled}
                onClick={() => act.levelRemoveGuitar?.()}
              >
                Delete
              </button>
            </div>
          </div>
          <div className="sg">
            <h5>Bring them to</h5>
            <div className="line">
              <select
                className="lvpick"
                disabled={model.running}
                value={model.targetValue}
                onChange={(event) => act.levelPref?.("target", event.target.value)}
              >
                {model.targetOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <input
                className="numbox"
                placeholder="−14"
                disabled={model.running}
                hidden={!model.customVisible}
                value={custom}
                onChange={(event) => setCustom(event.target.value)}
                onBlur={() => act.levelCustom?.(custom)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                }}
              />
            </div>
            <LevelsSeg
              options={metricOptions}
              value={model.metric}
              disabled={model.running}
              title="LUFS: how loud it sounds (recommended). Peak: its highest point, which jumps around more."
              onChange={(value) => act.levelPref?.("metric", value)}
            />
          </div>
          <span className="note2">
            Silent while it measures: the Floor plays to USB only. Nothing changes until you Apply, and Apply only moves
            each output block’s Level. Cancel, or closing Levels, puts the presets back.
          </span>
        </aside>
      ) : null}
      <div className="lm">
        <div className="lmhead">
          <button
            className={"btn" + (model.groups.length ? "" : " pri")}
            disabled={model.scanDisabled}
            title={model.scanTitle}
            onClick={() => act.levelScan?.()}
          >
            {model.scanLabel}
          </button>
          {model.cancelVisible ? (
            <button
              className="btn"
              title="Stop after the current snapshot; the presets are put back as they were"
              onClick={() => act.levelCancel?.()}
            >
              Cancel
            </button>
          ) : null}
          {half ? (
            <>
              <span className="note2">Bring to</span>
              <select
                className="lvpick"
                disabled={model.running}
                value={model.targetValue}
                onChange={(event) => act.levelPref?.("target", event.target.value)}
              >
                {model.targetOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <input
                className="numbox"
                placeholder="−14"
                disabled={model.running}
                hidden={!model.customVisible}
                value={custom}
                onChange={(event) => setCustom(event.target.value)}
                onBlur={() => act.levelCustom?.(custom)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                }}
              />
              <LevelsSeg
                options={metricOptions}
                value={model.metric}
                disabled={model.running}
                title="LUFS: how loud it sounds (recommended). Peak: its highest point, which jumps around more."
                onChange={(value) => act.levelPref?.("metric", value)}
              />
            </>
          ) : null}
          <LevelsProgress progress={model.progress} />
        </div>
        <LevelsAxis axis={model.axis} half={half} />
        <div className="rows2">
          {model.groups.map((group) => (
            <div key={group.number} style={{ display: "contents" }}>
              <div className={"lpre" + (group.skipped ? " skipped" : "")}>
                <b>
                  <i className="num">{group.numText}</i>
                  {group.name}
                  {group.current ? <span className="tag">loaded</span> : null}
                </b>
                <div
                  className="tr"
                  style={group.lastLeveledText ? { display: "flex", alignItems: "center" } : undefined}
                >
                  {group.lastLeveledText ? <em>{group.lastLeveledText}</em> : null}
                </div>
                <span />
                <em>
                  {group.snapshotCount} snapshot{group.snapshotCount === 1 ? "" : "s"}
                </em>
                {!half ? (
                  <span>
                    {group.canSkip ? (
                      <button
                        className="linkish"
                        disabled={model.running}
                        onClick={() => act.levelSkip?.(group.number)}
                      >
                        {group.skipLabel}
                      </button>
                    ) : null}
                  </span>
                ) : null}
              </div>
              {group.rows.map((row) => (
                <div key={row.key} className={"lrow " + row.kind + (row.off ? " off" : "")}>
                  <span title={row.labelTitle || undefined}>
                    {row.labelMain}
                    {row.labelSmall ? <small>{row.labelSmall}</small> : null}
                  </span>
                  <LevelsRowTrack row={row} axis={model.axis} />
                  <span className="m num">{row.measured}</span>
                  <span className="ch num" title={row.changeTitle || undefined}>
                    {row.changeText}
                    {row.changeSmall ? <small>{row.changeSmall}</small> : null}
                  </span>
                  {!half ? (
                    <span>
                      <LevelsOffsetStepper row={row} act={act} />
                    </span>
                  ) : null}
                </div>
              ))}
              {group.notScanned ? <span className="note2">{group.notScanned}</span> : null}
            </div>
          ))}
          {model.empty ? (
            <div className="lvempty">
              <b>{model.emptyTitle}</b>
              <span className="lvwhat">{model.levelsWhat}</span>
              {model.emptyText}
            </div>
          ) : null}
        </div>
        <div className="bar">
          <span className="note2" style={{ maxWidth: 520 }}>
            {model.message}
          </span>
          <span style={{ flex: 1 }} />
          <div className="legend">
            <span>
              <i style={{ background: "#3fb8ff" }} />
              too quiet
            </span>
            <span>
              <i style={{ background: "#f0a030" }} />
              too loud
            </span>
            <span>
              <i style={{ background: "none", border: "2px solid #eceef2", width: 7, height: 7 }} />
              after Apply
            </span>
          </div>
          <button className="btn" disabled={model.undoDisabled} onClick={() => act.levelUndo?.()}>
            {model.undoLabel}
          </button>
          <button
            className="btn pri"
            disabled={model.applyDisabled}
            title={model.applyTitle}
            onClick={() => act.levelApply?.()}
          >
            {model.applyLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
