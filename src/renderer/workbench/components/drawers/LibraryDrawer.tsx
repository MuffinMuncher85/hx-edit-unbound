// Shared drawer shell for capture and IR library tabs, search, rows, and selection.

import { Fragment, useState } from "react";
import type { MouseEvent } from "react";
import FallbackImage from "../../../shared/components/FallbackImage";
import { useShallow } from "zustand/react/shallow";
import { useOptionalWorkbenchStore } from "../../WorkbenchContext";
import type { WorkbenchActions } from "../../WorkbenchFacade";
import type { DrawerModel, DrawerMenuItem, DrawerRowModel } from "../../models";
import DrawerContextMenu from "./DrawerContextMenu";

const SEARCH =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/></svg>';

/** Sends a capture drawer click to the shared selection state with the visible drawer order. */
function selectDrawerCapture(
  data: DrawerModel,
  row: DrawerRowModel,
  event: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean },
  actions: WorkbenchActions,
): void {
  if (data.which !== "captures" || typeof row.item.id !== "string") return;
  const visibleIds = data.rows
    .flatMap((section) => section.rows)
    .map((item) => item.item.id)
    .filter((id): id is string => typeof id === "string");
  actions.libSelectCapture?.(
    row.item.id,
    { additive: event.metaKey || event.ctrlKey, range: event.shiftKey },
    visibleIds,
  );
}

/** Implements the `Row` helper in the library drawer module. */
function Row({
  data,
  row,
  actions,
  lifted,
  onMenu,
}: {
  data: DrawerModel;
  row: DrawerRowModel;
  actions: WorkbenchActions;
  lifted: boolean;
  onMenu: (event: MouseEvent, row: DrawerRowModel) => void;
}) {
  return (
    <button
      className={"caprow" + (row.on ? " on" : "") + (lifted ? " lifted" : "")}
      title={row.title}
      onPointerDown={(event) => actions.drawerLift(data.which, row.item, event)}
      onClick={(event) => selectDrawerCapture(data, row, event, actions)}
      onContextMenu={(event) => onMenu(event, row)}
    >
      {data.which === "captures" ? (
        <FallbackImage urls={row.pictureUrls} small alt="" />
      ) : (
        <span className="irwave" dangerouslySetInnerHTML={{ __html: data.irIcon }} />
      )}
      <div>
        <b>{row.name}</b>
        <small>{row.sub}</small>
      </div>
      <em className="num">{row.slotText}</em>
    </button>
  );
}

/** Implements the `LibraryDrawer` helper in the library drawer module. */
export default function LibraryDrawer({ data, actions }: { data?: DrawerModel; actions?: WorkbenchActions } = {}) {
  const drag = useOptionalWorkbenchStore(
    useShallow((state) => ({
      which: state.libraryDrag?.which ?? null,
      slot: state.libraryDrag?.slot ?? null,
    })),
  );
  const [menu, setMenu] = useState<DrawerMenuItem | null>(null);
  const dropRows = useOptionalWorkbenchStore((state) => state.dropTransfers) ?? [];
  if (!data) return null;
  const act = actions;
  const myDrops = dropRows.filter((row) => row.drawer === data.which);
  /** Opens the menu. */
  const openMenu = (event: MouseEvent, row: DrawerRowModel): void => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({ x: event.clientX, y: event.clientY, which: data.which, item: row.item, name: row.name });
  };
  /** Deletes the item. */
  const deleteItem = (item: DrawerMenuItem): void => {
    setMenu(null);
    act?.drawerDelete(item.which, item.item);
  };
  return (
    <>
      <h3>
        {data.title}
        <span>
          {data.countText}
          {data.canManage ? (
            <button
              className="xb"
              title="Manage them in the NAM library"
              aria-label="Manage them in the NAM library"
              onClick={() => act?.drawerManage()}
              dangerouslySetInnerHTML={{ __html: data.expandIcon }}
            />
          ) : null}
        </span>
      </h3>
      <label className="find">
        <span style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: SEARCH }} />
        <input
          type="search"
          placeholder={data.search}
          aria-label={data.search}
          value={data.query}
          onChange={(event) => act?.drawerQuery(event.target.value)}
        />
      </label>
      <div className="kindchips">
        {data.kinds
          ? data.chips.map((chip) => (
              <button
                key={chip.group || "all"}
                className={chip.on ? "on" : ""}
                onClick={() => act?.drawerChip(chip.group)}
              >
                {chip.label}
                <b className="num">{chip.count}</b>
              </button>
            ))
          : null}
      </div>
      <div className="caplist">
        {data.trouble ? <div className="none libtrouble">{data.trouble}</div> : null}
        {(data.rows || []).map((section, sectionIndex) => (
          <Fragment key={section.group || "group" + sectionIndex}>
            {section.group ? <div className="grp">{section.group}</div> : null}
            {section.rows.map((row) => (
              <Row
                key={`${String(row.item.storage ?? "ir-slot")}:${String(row.item.variant ?? "")}:${String(row.item.slot)}:${String(row.item.id ?? row.name)}`}
                data={data}
                row={row}
                actions={act as WorkbenchActions}
                onMenu={openMenu}
                lifted={drag?.which === data.which && drag.slot === row.item.slot}
              />
            ))}
          </Fragment>
        ))}
        {data.empty ? <div className="none">{data.empty}</div> : null}
      </div>
      {myDrops.length ? (
        <div className="dropresults" aria-live="polite">
          {myDrops.map((row) => (
            <div key={row.id} className="dropresult" data-state={row.state}>
              <b>{row.name}</b>
              <span>{row.label}</span>
              <small>{row.detail}</small>
            </div>
          ))}
        </div>
      ) : null}
      <div className="dfoot">{data.foot}</div>
      {menu ? <DrawerContextMenu menu={menu} onClose={() => setMenu(null)} onDelete={deleteItem} /> : null}
    </>
  );
}
