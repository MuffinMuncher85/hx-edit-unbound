// The library view's Floor slots list: the 1-127 rows, free ranges and slot detail row actions.

import type { ReactNode } from "react";
import FallbackImage from "../../../../shared/components/FallbackImage";
import { workbenchFreeRanges, workbenchUnusedVersions } from "../../../../../domain/workbench";
import type { WorkbenchActions } from "../../../WorkbenchFacade";
import type { LibraryDialogState, LibraryResolvedModel, LibrarySlotFilter, LibrarySlotView } from "./libraryTypes";
import { TICK, number3, versionInfo } from "./libraryModel";
import { slotShow } from "./librarySlotFilters";

/** Implements the `slotBadge` helper in the library slot list module. */
function slotBadge(row: LibrarySlotView): [string, string] {
  if (workbenchUnusedVersions([row]).length) return ["Unused version", "spare"];
  if (row.here) return ["This preset" + (row.users.length ? " + " + row.users.length + " more" : ""), "now"];
  return [row.users.length ? row.users.length + " preset" + (row.users.length === 1 ? "" : "s") : "None found", ""];
}

/** Implements the `FreeRangeRow` helper in the library slot list module. */
function FreeRangeRow({ from, to }: { from: number; to: number }) {
  return (
    <div className="free">
      <span>{from === to ? "Slot " + from + " is free" : "Slots " + from + " to " + to + " are free"}</span>
      <span>
        {to - from + 1} slot{to === from ? "" : "s"}
      </span>
    </div>
  );
}

/** Implements the `SlotCheck` helper in the library slot list module. */
function SlotCheck({
  row,
  checked,
  act,
}: {
  row: LibrarySlotView;
  checked: Set<number>;
  act: Partial<WorkbenchActions>;
}) {
  return (
    <span
      className={"chk" + (checked.has(row.slot) ? " on" : "") + (row.here ? " off" : "")}
      title={row.here ? "The loaded preset uses this slot" : "Select it to clear it with others"}
      onClick={(event) => {
        event.stopPropagation();
        if (row.here) return;
        act.libToggleCheck?.(row.slot);
      }}
    >
      {checked.has(row.slot) ? (
        <span style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: TICK }} />
      ) : null}
    </span>
  );
}

/** Implements the `SlotKind` helper in the library slot list module. */
function SlotKind({ row }: { row: LibrarySlotView }) {
  const version = versionInfo(row.version);
  return (
    <span className="kind">
      <i style={{ background: row.kind === "ir" ? "#f23091" : "#b070e0" }} />
      {row.kind === "ir" ? "IR" : "Capture" + (version && row.version !== "original" ? " · " + version.name : "")}
    </span>
  );
}

/** Implements the `SlotUseBadge` helper in the library slot list module. */
function SlotUseBadge({ row }: { row: LibrarySlotView }) {
  const [words, cls] = slotBadge(row);
  return (
    <span
      className={"use " + cls}
      title={[row.here ? "The loaded preset" : "", ...row.users.map((user) => number3(user.preset) + " " + user.name)]
        .filter(Boolean)
        .join("\n")}
    >
      {words}
    </span>
  );
}

/** Implements the `SlotClear` helper in the library slot list module. */
function SlotClear({
  row,
  clearing,
  openDialog,
}: {
  row: LibrarySlotView;
  clearing: Set<number>;
  openDialog: (dialog: LibraryDialogState) => void;
}) {
  return (
    <button
      className="btn sm"
      disabled={row.here || clearing.size > 0}
      title={
        row.here
          ? "The loaded preset uses this slot: load another preset to clear it (as HX Edit’s own Clear)"
          : "Take it off the Floor (asks first)"
      }
      onClick={(event) => {
        event.stopPropagation();
        openDialog({ kind: "clear", rows: [row] });
      }}
    >
      {clearing.has(row.slot) ? "Clearing…" : "Clear…"}
    </button>
  );
}

/** Implements the `SlotRow` helper in the library slot list module. */
function SlotRow({
  row,
  selected,
  checked,
  clearing,
  act,
  openDialog,
}: {
  row: LibrarySlotView;
  selected: boolean;
  checked: Set<number>;
  clearing: Set<number>;
  act: Partial<WorkbenchActions>;
  openDialog: (dialog: LibraryDialogState) => void;
}) {
  return (
    <div className={"r" + (selected ? " on" : "")} onClick={() => act.libSet?.({ slotSelected: row.slot })}>
      <SlotCheck row={row} checked={checked} act={act} />
      <span className="no">{row.slot}</span>
      <FallbackImage urls={row.pictureUrls} small loading="lazy" alt="" />
      <b>{row.name}</b>
      <SlotKind row={row} />
      <SlotUseBadge row={row} />
      <SlotClear row={row} clearing={clearing} openDialog={openDialog} />
    </div>
  );
}

/** Implements the `appendFreeRange` helper in the library slot list module. */
function appendFreeRange(list: ReactNode[], number: number, to: number, slot: LibrarySlotFilter, q: string): void {
  if (q || !["all", "free"].includes(slot.filter)) return;
  list.push(<FreeRangeRow key={"free" + number} from={number} to={to} />);
}

/** Implements the `appendSlotRow` helper in the library slot list module. */
function appendSlotRow(
  list: ReactNode[],
  row: LibrarySlotView,
  slot: LibrarySlotFilter,
  checked: Set<number>,
  clearing: Set<number>,
  act: Partial<WorkbenchActions>,
  openDialog: (dialog: LibraryDialogState) => void,
): void {
  list.push(
    <SlotRow
      key={row.slot}
      row={row}
      selected={row.slot === slot.selected}
      checked={checked}
      clearing={clearing}
      act={act}
      openDialog={openDialog}
    />,
  );
}

/** Builds the slot list. */
function buildSlotList(
  slotRows: LibrarySlotView[],
  slot: LibrarySlotFilter,
  q: string,
  match: (row: LibrarySlotView) => boolean,
  checked: Set<number>,
  clearing: Set<number>,
  act: Partial<WorkbenchActions>,
  openDialog: (dialog: LibraryDialogState) => void,
): ReactNode[] {
  const ranges = workbenchFreeRanges(slotRows.map((row) => row.slot));
  const starts = new Map(ranges.map(([from, to]) => [from, to]));
  const list: ReactNode[] = [];
  for (let number = 1; number <= 127; number++) {
    const to = starts.get(number);
    if (to !== undefined) {
      appendFreeRange(list, number, to, slot, q);
      number = to;
      continue;
    }
    const row = slotRows.find((item) => item.slot === number);
    if (!row || slot.filter === "free" || !match(row)) continue;
    appendSlotRow(list, row, slot, checked, clearing, act, openDialog);
  }
  return list;
}

/** Implements the `SlotList` helper in the library slot list module. */
function SlotList({
  model,
  slotRows,
  checked,
  clearing,
  act,
  openDialog,
}: {
  model: LibraryResolvedModel;
  slotRows: LibrarySlotView[];
  checked: Set<number>;
  clearing: Set<number>;
  act: Partial<WorkbenchActions>;
  openDialog: (dialog: LibraryDialogState) => void;
}) {
  const slot = model.slot;
  const activeShow = slotShow(slot.filter === "free" ? "all" : slot.filter);
  const q = slot.query || "";
  /** Implements the `match` operation. */
  const match = (row: LibrarySlotView): boolean =>
    (!q || row.name.toLowerCase().includes(q) || String(row.slot) === q) && activeShow(row);
  const list = buildSlotList(slotRows, slot, q, match, checked, clearing, act, openDialog);
  return (
    <>
      {list}
      {!list.length && slot.filter !== "free" && slot.filter !== "all" ? (
        <p className="note2">No slot matches.</p>
      ) : null}
    </>
  );
}

export default SlotList;
