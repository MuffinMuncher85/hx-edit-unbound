// The library view's capture cards and list rows: picture or list representations of one capture.

import FallbackImage from "../../../../shared/components/FallbackImage";
import type { WorkbenchActions } from "../../../WorkbenchFacade";
import type { LibraryCaptureRow, LibraryResolvedModel } from "./libraryTypes";
import { dateOf, fromWords, pictureUrls } from "./libraryModel";

/** Implements the `CaptureCardWhere` helper in the library capture items module. */
function CaptureCardWhere({ row, demo }: { row: LibraryCaptureRow; demo: boolean }) {
  return (
    <span className={"where" + ((row.irSlots || []).length ? " fl" : "")}>
      {(row.irSlots || []).length
        ? (demo ? "Demo · slot " : "Floor · slot ") + row.irSlots.join(", ")
        : (row.pendingSlots || []).length
          ? "Going to the Floor…"
          : "On this PC"}
    </span>
  );
}

/** Implements the `CaptureCard` helper in the library capture items module. */
export function CaptureCard({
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
      <CaptureCardWhere row={row} demo={demo} />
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

/** Implements the `CaptureListRow` helper in the library capture items module. */
export function CaptureListRow({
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
