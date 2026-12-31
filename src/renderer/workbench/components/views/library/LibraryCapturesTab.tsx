// The library view's captures tab: filters, search/sort toolbar, capture cards or rows, and the capture detail.

import type { WorkbenchActions } from "../../../WorkbenchFacade";
import type {
  LibraryAsk,
  LibraryCaptureRow,
  LibraryConfirm,
  LibraryDialogState,
  LibraryResolvedModel,
} from "./libraryTypes";
import { SEARCH, onFloor, slotCounting } from "./libraryModel";
import LibraryMeter from "./LibraryMeter";
import CaptureDetail from "./LibraryCaptureDetail";
import { CaptureCard, CaptureListRow } from "./LibraryCaptureItems";

interface GearOption {
  value: string;
  label: string;
  count: number;
}

/** Implements the `CaptureSidebar` helper in the library captures tab module. */
function CaptureSidebar({
  model,
  all,
  counting,
  gearOptions,
  count,
  act,
}: {
  model: LibraryResolvedModel;
  all: LibraryCaptureRow[];
  counting: { captures: number; irs: number; used: number };
  gearOptions: GearOption[];
  count: (test: (row: LibraryCaptureRow) => boolean) => number;
  act: Partial<WorkbenchActions>;
}) {
  const { filter, demo } = model;
  const instruments: Array<[string, string]> = [
    ["guitar", "Guitar"],
    ["bass", "Bass"],
  ];
  return (
    <aside className="lf">
      <h5>Library</h5>
      <button className={"fr" + (filter.where === "all" ? " on" : "")} onClick={() => act.libSet?.({ where: "all" })}>
        <span>All captures</span>
        <em className="num">{all.length}</em>
      </button>
      <button
        className={"fr" + (filter.where === "floor" ? " on" : "")}
        onClick={() => act.libSet?.({ where: "floor" })}
      >
        <span>{demo ? "In this demo" : "On the Floor"}</span>
        <em className="num">{count(onFloor)}</em>
      </button>
      <button className={"fr" + (filter.where === "pc" ? " on" : "")} onClick={() => act.libSet?.({ where: "pc" })}>
        <span>Only on this PC</span>
        <em className="num">{count((row) => !onFloor(row))}</em>
      </button>
      <h5>Kind</h5>
      {gearOptions.map((option) => (
        <button
          key={option.value}
          className={"fr" + (filter.gear === option.value ? " on" : "")}
          onClick={() => act.libSet?.({ gear: filter.gear === option.value ? null : option.value })}
        >
          <span>{option.label}</span>
          <em className="num">{option.count}</em>
        </button>
      ))}
      <h5>Instrument</h5>
      {instruments.map(([instrument, label]) => (
        <button
          key={instrument}
          className={"fr" + (filter.instrument === instrument ? " on" : "")}
          onClick={() => act.libSet?.({ instrument: filter.instrument === instrument ? "" : instrument })}
        >
          <span>{label}</span>
          <em className="num">{count((row) => row.instrument === instrument || row.instrument === "any")}</em>
        </button>
      ))}
      <span className="grow" />
      <LibraryMeter
        captures={counting.captures}
        irs={counting.irs}
        caption={demo ? "Captures and IRs share 128 demo slots." : "Captures and IRs share the Floor’s 128 IR slots."}
      />
    </aside>
  );
}

/** Implements the `CaptureToolbar` helper in the library captures tab module. */
function CaptureToolbar({
  model,
  menuOpen,
  onMenuOpen,
  send,
  askConfirm,
  act,
}: {
  model: LibraryResolvedModel;
  menuOpen: boolean;
  onMenuOpen: (open: boolean) => void;
  send: LibraryAsk;
  askConfirm: LibraryConfirm;
  act: Partial<WorkbenchActions>;
}) {
  const { filter, tab, tabs } = model;
  const checked = model.captureChecked || [];
  const allShown = model.rows.length > 0 && checked.length === model.rows.length;
  return (
    <div className="head">
      <div className="libtabs">
        {tabs.map((tabButton) => (
          <button
            key={tabButton.key}
            className={tab === tabButton.key ? "on" : ""}
            onClick={() => act.libSet?.({ tab: tabButton.key })}
          >
            {tabButton.label}
          </button>
        ))}
      </div>
      <label className="search">
        <span style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: SEARCH }} />
        <input
          type="search"
          placeholder="Search the library"
          spellCheck={false}
          value={filter.query || ""}
          onChange={(event) => act.libSet?.({ query: event.target.value })}
        />
      </label>
      <select className="lvpick" value={filter.sort} onChange={(event) => act.libSet?.({ sort: event.target.value })}>
        <option value="newest">Newest first</option>
        <option value="name">By name</option>
        <option value="kind">By kind</option>
        <option value="slot">By Floor slot</option>
      </select>
      <div className="seg2 layout">
        {["pictures", "list"].map((value) => (
          <button
            key={value}
            className={filter.layout === value ? "on" : ""}
            onClick={() => act.libSet?.({ layout: value })}
          >
            {value === "pictures" ? "Pictures" : "List"}
          </button>
        ))}
      </div>
      <span className="sp" />
      <button
        className="btn"
        disabled={!model.rows.length}
        title="Select every capture in the current list. Ctrl/Cmd-click adds one; Shift-click selects a range."
        onClick={() => act.libSelectAllCaptures?.()}
      >
        {allShown ? "Clear selection" : "Select all shown"}
      </button>
      {checked.length ? (
        <>
          <button
            className="btn"
            title="Put each selected capture in a free User IR slot without changing the selected block."
            onClick={() => act.libPlaceCaptures?.(checked)}
          >
            Put {checked.length} selected on Floor
          </button>
          <button
            className="btn danger"
            title="Delete the selected captures from this PC. The Floor keeps what it already has."
            onClick={async () => {
              if (
                await askConfirm(
                  "Delete " +
                    checked.length +
                    " selected capture" +
                    (checked.length === 1 ? "" : "s") +
                    " from this PC? The Floor keeps what it has; the selected captures' slots are not cleared.",
                  "Delete",
                )
              )
                act.libRemoveCaptures?.(checked);
            }}
          >
            Delete selected…
          </button>
        </>
      ) : null}
      <button className="btn" onClick={() => act.setView?.("open", "tone")}>
        ☁ Find more on TONE3000
      </button>
      <span style={{ position: "relative" }}>
        <button className="btn pri" onClick={() => onMenuOpen(!menuOpen)}>
          Import .nam files ▾
        </button>
        {menuOpen ? (
          <div className="lmenu">
            <button
              onClick={() => {
                onMenuOpen(false);
                send("choose", { kind: "nam" });
              }}
            >
              NAM files…<small>Choose one or more .nam files</small>
            </button>
            <button
              onClick={() => {
                onMenuOpen(false);
                send("choose", { kind: "namFolder" });
              }}
            >
              A folder…<small>Every .nam file in it and its subfolders</small>
            </button>
          </div>
        ) : null}
      </span>
    </div>
  );
}

/** Implements the `CaptureList` helper in the library captures tab module. */
function CaptureList({
  model,
  rows,
  selected,
  checked,
  act,
}: {
  model: LibraryResolvedModel;
  rows: LibraryCaptureRow[];
  selected: string;
  checked: Set<string>;
  act: Partial<WorkbenchActions>;
}) {
  const { filter, library, catalog, demo } = model;
  const said = model.words || { trouble: "", empty: "", none: "" };
  return (
    <div className={filter.layout === "pictures" ? "cg5" : "lrows"}>
      {said.trouble ? (
        <div className="libtrouble">
          {said.trouble}
          {library.problem && library.problem.folder ? <small>Library folder: {library.problem.folder}</small> : null}
        </div>
      ) : null}
      {filter.layout === "pictures" ? (
        rows.map((row) => (
          <CaptureCard
            key={row.id}
            row={row}
            selected={row.id === selected}
            checked={checked.has(row.id)}
            demo={demo}
            library={library}
            catalog={catalog}
            act={act}
          />
        ))
      ) : (
        <>
          <div className="lr2 h">
            {[...["", "Name", "Kind", "Instrument", demo ? "In this demo" : "On the Floor", "Added"]].map(
              (word, index) => (
                <span key={index}>{word}</span>
              ),
            )}
          </div>
          {rows.map((row) => (
            <CaptureListRow
              key={row.id}
              row={row}
              selected={row.id === selected}
              checked={checked.has(row.id)}
              library={library}
              catalog={catalog}
              act={act}
            />
          ))}
        </>
      )}
      {said.empty ? <p className="note2">{said.empty}</p> : null}
      {!rows.length && !said.empty && !said.trouble ? <p className="note2">{said.none}</p> : null}
    </div>
  );
}

/** Implements the `LibraryCapturesTab` helper in the library captures tab module. */
export default function LibraryCapturesTab({
  model,
  act,
  send,
  askConfirm,
  menuOpen,
  onMenuOpen,
  openDialog,
}: {
  model: LibraryResolvedModel;
  act: Partial<WorkbenchActions>;
  send: LibraryAsk;
  askConfirm: LibraryConfirm;
  menuOpen: boolean;
  onMenuOpen: (open: boolean) => void;
  openDialog: (dialog: LibraryDialogState) => void;
}) {
  const { library, state, all, rows, selected } = model;
  /** Implements the `count` operation. */
  const count = (test: (row: LibraryCaptureRow) => boolean): number => all.filter(test).length;
  const gearOptions = Object.entries(library.gears || {})
    .map(([value, label]) => ({ value, label, count: count((row) => row.gear === value) }))
    .filter((option) => option.count);
  const selectedRow = all.find((row) => row.id === selected) || null;
  const checked = new Set(model.captureChecked || []);
  const counting = slotCounting(state);
  return (
    <div className="lib2">
      <CaptureSidebar model={model} all={all} counting={counting} gearOptions={gearOptions} count={count} act={act} />
      <div className="lm2">
        <CaptureToolbar
          model={model}
          menuOpen={menuOpen}
          onMenuOpen={onMenuOpen}
          send={send}
          askConfirm={askConfirm}
          act={act}
        />
        <CaptureList model={model} rows={rows} selected={selected} checked={checked} act={act} />
      </div>
      <aside className="cd">
        {selectedRow ? (
          <CaptureDetail
            row={selectedRow}
            model={model}
            send={send}
            askConfirm={askConfirm}
            act={act}
            openDialog={openDialog}
          />
        ) : (
          <>
            <div />
            <div className="lvempty">Pick a capture to see it here.</div>
          </>
        )}
      </aside>
    </div>
  );
}
