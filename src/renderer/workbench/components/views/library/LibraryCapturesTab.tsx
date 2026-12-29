// The library view's captures tab: filters, search/sort toolbar, capture cards or rows, and the capture detail.

import type { CSSProperties } from "react";
import FallbackImage from "../../../../shared/components/FallbackImage";
import type { WorkbenchActions } from "../../../WorkbenchFacade";
import type {
  LibraryAsk,
  LibraryCaptureRow,
  LibraryConfirm,
  LibraryDialogState,
  LibraryResolvedModel,
  LibraryVersionsData,
} from "./libraryTypes";
import {
  SEARCH,
  dateOf,
  deleteCaptureMessage,
  fromWords,
  lightWords,
  onFloor,
  pictureUrls,
  slotCounting,
} from "./libraryModel";
import LibraryFloorActions from "./LibraryFloorActions";
import LibraryMeter from "./LibraryMeter";
import LibraryVersions from "./LibraryVersions";

interface GearOption {
  value: string;
  label: string;
  count: number;
}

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

function CaptureToolbar({
  model,
  menuOpen,
  onMenuOpen,
  send,
  act,
}: {
  model: LibraryResolvedModel;
  menuOpen: boolean;
  onMenuOpen: (open: boolean) => void;
  send: LibraryAsk;
  act: Partial<WorkbenchActions>;
}) {
  const { filter, tab, tabs } = model;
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

function CaptureCard({
  row,
  selected,
  demo,
  library,
  catalog,
  act,
}: {
  row: LibraryCaptureRow;
  selected: boolean;
  demo: boolean;
  library: LibraryResolvedModel["library"];
  catalog: LibraryResolvedModel["catalog"];
  act: Partial<WorkbenchActions>;
}) {
  const light = (row.versions || []).find((version) => version.key === row.defaultVersion);
  const from = fromWords(row);
  return (
    <button
      className={"cc" + (selected ? " on" : "")}
      title={row.name}
      onClick={() => act.libSet?.({ selected: row.id })}
    >
      <span className={"where" + ((row.irSlots || []).length ? " fl" : "")}>
        {(row.irSlots || []).length
          ? (demo ? "Demo · slot " : "Floor · slot ") + row.irSlots.join(", ")
          : (row.pendingSlots || []).length
            ? "Going to the Floor…"
            : "On this PC"}
      </span>
      {light ? <span className="lt">{light.label}</span> : null}
      <FallbackImage urls={pictureUrls(library, catalog, row.icon)} small loading="lazy" alt="" />
      <b>{row.name}</b>
      <small>
        {(row.gearLabel || "Unsorted") +
          (from === "tone3000" ? " · from TONE3000" : from === "file" ? " · from a file" : "")}
      </small>
    </button>
  );
}

function CaptureListRow({
  row,
  selected,
  library,
  catalog,
  act,
}: {
  row: LibraryCaptureRow;
  selected: boolean;
  library: LibraryResolvedModel["library"];
  catalog: LibraryResolvedModel["catalog"];
  act: Partial<WorkbenchActions>;
}) {
  const instrument = (library.instruments || {})[row.instrument] || row.instrument || "";
  return (
    <button className={"lr2" + (selected ? " on" : "")} onClick={() => act.libSet?.({ selected: row.id })}>
      <FallbackImage urls={pictureUrls(library, catalog, row.icon)} small loading="lazy" alt="" />
      <b>{row.name}</b>
      <span>{row.gearLabel || "Unsorted"}</span>
      <span>{instrument}</span>
      <span className="num">{(row.irSlots || []).length ? "slot " + row.irSlots.join(", ") : "—"}</span>
      <span>{row.added ? dateOf(row.added) : ""}</span>
    </button>
  );
}

function CaptureList({
  model,
  rows,
  selected,
  act,
}: {
  model: LibraryResolvedModel;
  rows: LibraryCaptureRow[];
  selected: string;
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

function CaptureKindSelects({
  row,
  library,
  act,
}: {
  row: LibraryCaptureRow;
  library: LibraryResolvedModel["library"];
  act: Partial<WorkbenchActions>;
}) {
  return (
    <>
      <select
        value={row.gear}
        onChange={(event) => act.libAsk?.("library", { do: "gear", id: row.id, value: event.target.value })}
      >
        {!library.gears[row.gear] ? <option value="">Unsorted</option> : null}
        {Object.entries(library.gears || {}).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <select
        value={row.instrumentChosen ? row.instrument : ""}
        onChange={(event) => act.libAsk?.("library", { do: "instrument", id: row.id, value: event.target.value })}
      >
        <option value="">Automatic ({(library.instruments || {})[row.instrument] || row.instrument})</option>
        {Object.entries(library.instruments || {}).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </>
  );
}

function CaptureFrom({ source, row, act }: { source: string; row: LibraryCaptureRow; act: Partial<WorkbenchActions> }) {
  return (
    <dd>
      {source === "tone3000" ? (
        <>
          TONE3000 ·{" "}
          <button className="linkish" onClick={() => act.libAsk?.("library", { do: "openSource", id: row.id })}>
            open its page
          </button>
        </>
      ) : source === "file" ? (
        "A file on this PC"
      ) : source ? (
        row.source
      ) : (
        "—"
      )}
    </dd>
  );
}

function CaptureFloorPlace({ row }: { row: LibraryCaptureRow }) {
  return (
    <dd>
      {(row.irSlots || []).length ? (
        <>
          <b style={{ fontWeight: 600 }}>
            {((row.irSlots || []).length > 1 ? "Slots " : "Slot ") + row.irSlots.join(", ")}
          </b>
          {row.slotState && row.slotState !== "verified" ? (
            <span className="note2"> (being checked)</span>
          ) : (row.rememberedSlots || []).length ? (
            <span className="note2"> (remembered; read again before use)</span>
          ) : null}
        </>
      ) : (
        <span className="note2">
          {(row.pendingSlots || []).length
            ? "Going to slot " + row.pendingSlots.join(", ") + "…"
            : "Not on the Floor yet"}
        </span>
      )}
    </dd>
  );
}

function CaptureDetail({
  row,
  model,
  send,
  askConfirm,
  act,
  openDialog,
}: {
  row: LibraryCaptureRow;
  model: LibraryResolvedModel;
  send: LibraryAsk;
  askConfirm: LibraryConfirm;
  act: Partial<WorkbenchActions>;
  openDialog: (dialog: LibraryDialogState) => void;
}) {
  const { library, catalog, demo, floorStatus } = model;
  const fs = floorStatus || {};
  const source = fromWords(row);
  const heroStyle: CSSProperties =
    catalog.scenes && catalog.scenes.studio
      ? { backgroundImage: 'url("' + (catalog.scenes.studio.small ? catalog.scenes.studio.small.picture : "") + '")' }
      : {};
  const versionsData: LibraryVersionsData = {
    ...model,
    toolsRunning: !!(fs.tools && fs.tools.running),
    toolsText: fs.tools && fs.tools.text,
    toolsError: fs.tools && fs.tools.error,
    toolsCancelled: fs.tools && fs.tools.cancelled,
    toolsBusy: !!(fs.tools && fs.tools.running),
    optimize: fs.optimize,
    optimizeRunning: !!(fs.optimize && fs.optimize.running),
    lightRunning: !!(fs.light && fs.light.running),
    lightText: lightWords(fs.light),
  };
  return (
    <>
      <div className="hero" style={heroStyle}>
        <FallbackImage urls={pictureUrls(library, catalog, row.icon)} alt="" />
        <button className="btn" onClick={() => act.libPicture?.(row)}>
          Change picture…
        </button>
      </div>
      <div className="body">
        <h3>
          {row.name}
          <span>{row.added ? "added " + dateOf(row.added) : ""}</span>
        </h3>
        <dl className="kv2">
          <dt>Kind</dt>
          <dd style={{ display: "grid", gap: 6 }}>
            <CaptureKindSelects row={row} library={library} act={act} />
          </dd>
          <dt>From</dt>
          <CaptureFrom source={source} row={row} act={act} />
          <dt>{demo ? "In this demo" : "On the Floor"}</dt>
          <CaptureFloorPlace row={row} />
        </dl>
        <LibraryFloorActions row={row} data={model} act={act} openDialog={openDialog} />
        <LibraryVersions row={row} data={versionsData} act={act} openDialog={openDialog} />
      </div>
      <div className="foot">
        <span className="sp" />
        <button
          className="btn"
          title="Copy the capture’s .nam file to a folder of your choice"
          onClick={() => send("choose", { kind: "export", id: row.id })}
        >
          Export…
        </button>
        <button
          className="btn danger"
          title="Delete it from the library on this PC. The Floor keeps what it has: its slot is not cleared."
          onClick={async () => {
            if (await askConfirm(deleteCaptureMessage(row), "Delete"))
              act.libAsk?.("library", { do: "remove", id: row.id });
          }}
        >
          Delete from this PC…
        </button>
      </div>
    </>
  );
}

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
  const count = (test: (row: LibraryCaptureRow) => boolean): number => all.filter(test).length;
  const gearOptions = Object.entries(library.gears || {})
    .map(([value, label]) => ({ value, label, count: count((row) => row.gear === value) }))
    .filter((option) => option.count);
  const selectedRow = all.find((row) => row.id === selected) || null;
  const counting = slotCounting(state);
  return (
    <div className="lib2">
      <CaptureSidebar model={model} all={all} counting={counting} gearOptions={gearOptions} count={count} act={act} />
      <div className="lm2">
        <CaptureToolbar model={model} menuOpen={menuOpen} onMenuOpen={onMenuOpen} send={send} act={act} />
        <CaptureList model={model} rows={rows} selected={selected} act={act} />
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
