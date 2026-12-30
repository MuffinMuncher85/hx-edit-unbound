// Renders the Focus Mode picker for browsing and selecting models, captures, and IRs.

import { traceRender } from "../../shared/dev/renderTrace";
import { useEffect, useRef } from "react";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import FallbackImage from "../../shared/components/FallbackImage";
import { useFocusRuntime, useFocusStore } from "../FocusContext";
import { useFocusLook } from "../hooks/useFocusLook";
import type { FocusCapture, FocusCatalogFolder, FocusCatalogList } from "../models";

/** Implements the `Row` helper in the focus picker module. */
function Row({
  urls,
  note,
  current,
  onClick,
  children,
}: {
  urls: string[];
  note?: string;
  current?: boolean;
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <button className={"row" + (current ? " cur" : "")} onClick={onClick}>
      <FallbackImage urls={urls} small alt="" />
      <span>{children}</span>
      <small>{note || ""}</small>
    </button>
  );
}

/** Implements the `FocusPicker` helper in the focus picker module. */
export default function FocusPicker() {
  traceRender("FocusPicker");
  const { store, ask } = useFocusRuntime();
  const catalog = useFocusStore((s) => s.catalog);
  const state = useFocusStore((s) => s.state);
  const picking = useFocusStore((s) => s.picking);
  const pickedKind = useFocusStore((s) => s.pickedKind);
  const pickerQuery = useFocusStore((s) => s.pickerQuery);
  const look = useFocusLook();
  const block = picking && look ? look.current() : null;
  const rowsRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!picking || picking === "capture") return undefined;
    const timer = setTimeout(() => searchRef.current && searchRef.current.focus(), 60);
    return () => clearTimeout(timer);
  }, [picking]);
  useEffect(() => {
    if (rowsRef.current) rowsRef.current.scrollTop = 0;
  }, [pickerQuery, pickedKind, picking]);

  if (!block || !picking || !catalog || !state) {
    return (
      <aside className="picker" id="picker" aria-label="Choose" inert>
        <header>
          <h2 id="pickerTitle" />
          <button id="pickerClose">Close</button>
        </header>
        <input id="pickerSearch" type="search" placeholder="Search every model" autoComplete="off" spellCheck="false" />
        <div className="kinds" id="pickerKinds" />
        <div className="rows" id="pickerRows" />
      </aside>
    );
  }

  const lists: FocusCatalogList[] = catalog.lists || [];
  const captures: FocusCapture[] = state.captures || [];
  const query = picking === "capture" ? "" : pickerQuery.trim().toLowerCase();
  /** Implements the `captureUrls` helper in the focus picker module. */
  const captureUrls = (c: FocusCapture): string[] =>
    ((catalog.captures && catalog.captures.pictures) || []).map((url) =>
      url.replace("{icon}", encodeURIComponent(c.icon || "")),
    );
  const taken = look.capture(block);
  /** Implements the `close` operation. */
  const close = () => store.getState().closePicker();
  /** Chooses the capture. */
  const chooseCapture = (c: FocusCapture): void => {
    ask("capture", { dsp: block.dsp, id: block.id, slot: c.slot });
    close();
  };
  /** Implements the `captureRow` helper in the focus picker module. */
  const captureRow = (c: FocusCapture): ReactElement => (
    <Row
      key={"capture:" + c.slot}
      urls={captureUrls(c)}
      note={query ? look.namKind(c) : "slot " + c.slot}
      current={!!taken && taken.slot === c.slot}
      onClick={() => chooseCapture(c)}
    >
      {c.name}
    </Row>
  );
  /** Implements the `modelRow` helper in the focus picker module. */
  const modelRow = (symbol: string, note: string, folder: string): ReactElement | null => {
    const m = catalog.models?.[symbol];
    if (!m) return null;
    const version = m.stereo && folder === "Stereo" ? true : m.stereo && folder === "Mono" ? false : null;
    const choice = version === null ? { symbol } : { symbol, stereo: version };
    const current = symbol === block.model && (version === null || version === (block.stereo === true));
    return (
      <Row
        key={symbol + (version === null ? "" : ":" + version)}
        urls={m.pictures || []}
        note={note}
        current={current}
        onClick={() => {
          ask("model", { dsp: block.dsp, id: block.id, ...choice });
          close();
        }}
      >
        {m.name || symbol}
      </Row>
    );
  };
  /** Implements the `searchRows` helper in the focus picker module. */
  const searchRows = (query: string): ReactNode[] => {
    const rows: ReactNode[] = [];
    /** Adds the folder. */
    const addFolder = (group: FocusCatalogList, folder: FocusCatalogFolder): void => {
      for (const symbol of folder.models) {
        const m = catalog.models?.[symbol];
        if (!m || !(m.name || symbol).toLowerCase().includes(query)) continue;
        const row = modelRow(symbol, group.name + (folder.name ? ", " + folder.name : ""), folder.name);
        if (row) rows.push(row);
      }
    };
    for (const group of lists) for (const folder of group.folders) addFolder(group, folder);
    rows.push(...captures.filter((c) => (c.name || "").toLowerCase().includes(query)).map(captureRow));
    return rows;
  };
  /** Implements the `captureRows` helper in the focus picker module. */
  const captureRows = (): ReactNode[] => {
    const rows: ReactNode[] = [];
    for (const kind of look.namKinds()) {
      const mine = captures.filter((c) => look.namKind(c) === kind.name);
      if (!mine.length) continue;
      rows.push(<h3 key={"kind:" + kind.name}>{kind.name}</h3>, ...mine.map(captureRow));
    }
    return rows;
  };
  /** Implements the `folderRows` helper in the focus picker module. */
  const folderRows = (folders: FocusCatalogFolder[]): ReactNode[] => {
    const multi = folders.length > 1;
    const rows: ReactNode[] = [];
    for (const folder of folders) {
      if (multi) rows.push(<h3 key={"folder:" + folder.name}>{folder.name}</h3>);
      rows.push(...folderModelRows(folder));
    }
    return rows;
  };
  /** Implements the `folderModelRows` helper in the focus picker module. */
  const folderModelRows = (folder: FocusCatalogFolder): ReactNode[] => {
    const rows: ReactNode[] = [];
    for (const symbol of folder.models) {
      const row = modelRow(symbol, "", folder.name);
      if (row) rows.push(row);
    }
    return rows;
  };

  const body: ReactNode[] = [];
  if (query) {
    body.push(...searchRows(query));
    body.splice(80);
    if (!body.length) body.push(<p key="none">Nothing matches that search.</p>);
  } else if (picking === "capture" || pickedKind === "NAM") {
    body.push(...captureRows());
    if (!body.length) body.push(<p key="none">No capture on the Floor yet. Put one there from the NAM tab.</p>);
  } else {
    const group = lists.find((g) => g.name === pickedKind) || lists[0];
    const folders = group ? group.folders : [];
    body.push(...folderRows(folders));
  }

  return (
    <aside className="picker open" id="picker" aria-label="Choose">
      <header>
        <h2 id="pickerTitle">{picking === "capture" ? "Captures on the Floor" : "Change the model"}</h2>
        <button id="pickerClose" onClick={close}>
          Close
        </button>
      </header>
      <input
        ref={searchRef}
        id="pickerSearch"
        type="search"
        placeholder="Search every model"
        autoComplete="off"
        spellCheck="false"
        hidden={picking === "capture"}
        value={pickerQuery}
        onChange={(event) => store.getState().setPickerQuery(event.target.value)}
      />
      <div className="kinds" id="pickerKinds" hidden={picking === "capture"}>
        {picking === "model"
          ? [...lists, { name: "NAM", tint: [176, 112, 224] }].map((group) => (
              <button
                key={group.name}
                className={!query && group.name === pickedKind ? "on" : ""}
                style={{ "--k": group.tint.join(" ") } as CSSProperties}
                onClick={() => store.getState().setPickerKind(group.name)}
              >
                {group.name}
              </button>
            ))
          : null}
      </div>
      <div className="rows" id="pickerRows" ref={rowsRef}>
        {body}
      </div>
    </aside>
  );
}
