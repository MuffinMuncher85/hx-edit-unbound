// Renders the preset drawer with search, pinned presets, and preset loading.

import { useEffect, useRef } from "react";
import type { WorkbenchActions } from "../../WorkbenchFacade";
import type { PresetDrawerModel, PresetDrawerRowModel } from "../../models";

const SEARCH =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/></svg>';

/** Implements the `Row` helper in the preset drawer module. */
function Row({ row, onChoose }: { row: PresetDrawerRowModel; onChoose: (index: number) => void }) {
  return (
    <button
      className={"prow" + (row.current ? " cur" : "") + (row.blank ? " blank" : "") + (row.pinned ? " pinned" : "")}
      title={row.title}
      onClick={() => onChoose(row.index)}
    >
      <span className={"num" + (row.pinned ? " pinmark" : "")}>{row.number}</span>
      <span>{row.name}</span>
    </button>
  );
}

/** Implements the `PresetDrawer` helper in the preset drawer module. */
export default function PresetDrawer({ data, actions }: { data?: PresetDrawerModel; actions?: WorkbenchActions } = {}) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const act = actions;
  useEffect(() => {
    const list = listRef.current;
    if (!data || !data.center || !list) return;
    const row = list.querySelector<HTMLElement>(".cur:not(.pinned)");
    if (!row) return;
    const top = row.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
    list.scrollTop = Math.max(0, top - (list.clientHeight - row.offsetHeight) / 2);
  }, [data && data.center]);
  if (!data) return null;
  /** Implements the `choose` operation. */
  const choose = (index: number): void => {
    act?.presetDrawerChoose(index);
  };
  return (
    <>
      <h3>
        Presets
        <span>
          {data.headerSide}
          {data.canExpand ? (
            <button
              className="xb"
              title="The whole setlist on one screen"
              aria-label="The whole setlist on one screen"
              onClick={() => act?.presetDrawerExpand()}
              dangerouslySetInnerHTML={{ __html: data.expandIcon }}
            />
          ) : null}
        </span>
      </h3>
      <label className="find">
        <span style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: SEARCH }} />
        <input
          type="search"
          placeholder="Search presets"
          aria-label="Search presets"
          value={data.query}
          onChange={(event) => act?.presetDrawerQuery(event.target.value)}
        />
      </label>
      <div
        className="slbar"
        style={data.setlistExists || data.strip ? { display: "grid", gap: 6, margin: "0 10px 8px" } : undefined}
      >
        {data.setlistExists ? (
          <select
            className="slpick"
            title="Show another setlist’s presets (nothing is loaded)"
            aria-label="Setlist"
            value={String(data.shownSetlist)}
            onChange={(event) => act?.presetDrawerLookAt(Number(event.target.value))}
          >
            {data.setlists.map((item) => (
              <option key={item.index} value={String(item.index)}>
                {item.label}
              </option>
            ))}
          </select>
        ) : null}
        {data.strip ? (
          <div className="elsewhere small">
            <span>
              You are looking at <b>{data.strip.lookedAtName}</b>. Still loaded: <b>{data.strip.loadedName}</b> in{" "}
              {data.strip.loadedSetlistName}.
            </span>
            <span className="sp" />
            <button className="btn sm" onClick={() => act?.presetDrawerLookAt(data.strip?.backIndex ?? 0)}>
              {data.strip.backLabel}
            </button>
          </div>
        ) : null}
      </div>
      <div className="prows" ref={listRef}>
        {data.pinnedRows.map((row) => (
          <Row key={"p" + row.index} row={row} onChoose={choose} />
        ))}
        {data.pinnedRows.length ? (
          <div
            className="grp"
            style={{
              padding: "8px 10px 4px",
              color: "var(--faint)",
              fontSize: 11,
              letterSpacing: ".04em",
              textTransform: "uppercase",
            }}
          >
            All presets
          </div>
        ) : null}
        {data.rows.map((row) => (
          <Row key={"r" + row.index} row={row} onChoose={choose} />
        ))}
        {data.readState !== "ok" ? (
          <div className="wait">
            {data.wait ? (
              <>
                HX Edit did not give {data.shownName}’s presets.{" "}
                <button onClick={() => act?.presetDrawerRetry(data.shownSetlist)}>Try again</button>
              </>
            ) : (
              <>Reading {data.shownName} from the Floor…</>
            )}
          </div>
        ) : data.emptyText ? (
          <div className="none">{data.emptyText}</div>
        ) : null}
      </div>
      <div className="dfoot">Click a preset to load it, as the list under the preset’s name does.</div>
    </>
  );
}
