// Renders the searchable preset dropdown, including pinned and setlist entries.

import { useEffect, useRef } from "react";
import { useWorkbenchRuntime, useWorkbenchStore } from "../../WorkbenchContext";
import type { PresetListRow } from "../../models";
import { useSetlistBrowse } from "../../hooks/useSetlistBrowse";

/** Implements the `Row` helper in the preset dropdown module. */
function Row({ row, onChoose }: { row: PresetListRow; onChoose: (index: number) => void }) {
  return (
    <button
      className={(row.current ? "cur" : "") + (row.pinned ? " pinned" : "")}
      title={row.pinned ? "Pinned" : undefined}
      onClick={() => onChoose(row.index)}
    >
      <span className="num">{row.number}</span>
      <span>{row.name}</span>
    </button>
  );
}

type ListEntry = (PresetListRow & { pinnedKey: string }) | { separator: true };

/** Implements the `PresetDropdown` helper in the preset dropdown module. */
export default function PresetDropdown() {
  const { actions } = useWorkbenchRuntime();
  const data = useWorkbenchStore((state) => state.presetList);
  const listOpen = useWorkbenchStore((state) => state.presetListOpen);
  const open = listOpen && data;
  const listRef = useRef<HTMLDivElement | null>(null);
  const browser = useSetlistBrowse();

  // Center the loaded preset when the list opens, without scrolling the page behind it.
  useEffect(() => {
    const list = listRef.current;
    if (!open || !list) return;
    const row = list.querySelector<HTMLElement>(".cur:not(.pinned)");
    if (!row) return;
    const top = row.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
    list.scrollTop = Math.max(0, top - (list.clientHeight - row.offsetHeight) / 2);
  }, [open]);

  if (!open || !data) return null;
  const two = !!data.two;
  const rows: ListEntry[] = [
    ...data.pinnedRows.map((row) => ({ ...row, pinnedKey: "p" })),
    ...(data.pinnedRows.length ? [{ separator: true as const }] : []),
    ...data.rows.map((row) => ({ ...row, pinnedKey: "r" })),
  ];
  const rowList = rows.map((row, index) =>
    "separator" in row ? (
      <hr key={"hr" + index} />
    ) : (
      <Row key={row.pinnedKey + index} row={row} onChoose={(value) => actions.choosePreset(value)} />
    ),
  );
  return (
    <div ref={listRef} className={"drop" + (two ? " two" : "")} id="presetList" style={{ left: data.left }}>
      {!two ? (
        rowList
      ) : (
        <>
          <div className="sl">
            <h6>Setlists</h6>
            {data.setlists.map((item) => (
              <button
                key={item.index}
                className={item.shown ? "here" : ""}
                title={
                  item.loaded
                    ? "The loaded preset is in this setlist"
                    : "Show " + item.name + "’s presets (nothing is loaded)"
                }
                onClick={() => browser.look(item.index)}
              >
                <span>{item.name}</span>
                {item.loaded ? <i className="dot" /> : <em>{item.count}</em>}
              </button>
            ))}
            <p>Looking at a setlist changes nothing. The dot is the setlist the loaded preset is in.</p>
          </div>
          <div className="pl">
            <h6>
              <b>{data.shownName}</b>
              <span>click a preset to load it</span>
            </h6>
            {data.readState === "ok" ? (
              rowList
            ) : (
              <div className="wait">
                {data.wait && data.wait.failed ? (
                  <>
                    HX Edit did not give {data.shownName}’s presets.{" "}
                    <button onClick={() => browser.retry(data.shownIndex)}>Try again</button>
                  </>
                ) : (
                  <>Reading {data.shownName} from the Floor…</>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
