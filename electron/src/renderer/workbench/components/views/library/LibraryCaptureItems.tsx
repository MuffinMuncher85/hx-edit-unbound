// The library view's capture cards and list rows: picture or list representations of one capture.

import FallbackImage from "../../../../shared/components/FallbackImage";
import type { WorkbenchActions } from "../../../WorkbenchFacade";
import type { LibraryCaptureRow, LibraryResolvedModel } from "./libraryTypes";
import { dateOf, fromWords, pictureUrls } from "./libraryModel";

/** Applies one capture click with the platform additive and range modifiers. */
function selectCapture(
  act: Partial<WorkbenchActions>,
  row: LibraryCaptureRow,
  event: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean },
): void {
  act.libSelectCapture?.(row.id, {
    additive: event.metaKey || event.ctrlKey,
    range: event.shiftKey,
  });
}

/** Builds a card's source line from its gear and origin. */
function captureCardSource(row: LibraryCaptureRow): string {
  const from = fromWords(row);
  return (
    (row.gearLabel || "Unsorted") + (from === "tone3000" ? " · from TONE3000" : from === "file" ? " · from a file" : "")
  );
}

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
  checked,
  demo,
  library,
  catalog,
  act,
}: {
  row: LibraryCaptureRow;
  selected: boolean;
  checked: boolean;
  demo: boolean;
  library: LibraryResolvedModel["library"];
  catalog: LibraryResolvedModel["catalog"];
  act: Partial<WorkbenchActions>;
}) {
  const light = (row.versions || []).find((version) => version.key === row.defaultVersion);
  return (
    <button
      className={"cc" + (selected ? " on" : "") + (checked ? " picked" : "")}
      title={row.name}
      onClick={(event) => selectCapture(act, row, event)}
    >
      <CaptureCardWhere row={row} demo={demo} />
      {light ? <span className="lt">{light.label}</span> : null}
      <FallbackImage urls={pictureUrls(library, catalog, row.icon)} small loading="lazy" alt="" />
      <b>{row.name}</b>
      <small>{captureCardSource(row)}</small>
    </button>
  );
}

/** Implements the `CaptureListRow` helper in the library capture items module. */
export function CaptureListRow({
  row,
  selected,
  checked,
  library,
  catalog,
  act,
}: {
  row: LibraryCaptureRow;
  selected: boolean;
  checked: boolean;
  library: LibraryResolvedModel["library"];
  catalog: LibraryResolvedModel["catalog"];
  act: Partial<WorkbenchActions>;
}) {
  const instrument = (library.instruments || {})[row.instrument] || row.instrument || "";
  return (
    <button
      className={"lr2" + (selected ? " on" : "") + (checked ? " picked" : "")}
      onClick={(event) => selectCapture(act, row, event)}
    >
      <FallbackImage urls={pictureUrls(library, catalog, row.icon)} small loading="lazy" alt="" />
      <b>{row.name}</b>
      <span>{row.gearLabel || "Unsorted"}</span>
      <span>{instrument}</span>
      <span className="num">{(row.irSlots || []).length ? "slot " + row.irSlots.join(", ") : "—"}</span>
      <span>{row.added ? dateOf(row.added) : ""}</span>
    </button>
  );
}
