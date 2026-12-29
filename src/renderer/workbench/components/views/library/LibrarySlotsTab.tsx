// The library view's Floor slots tab: slot filters, the 1-127 list, preview slot 128 and the selected slot detail.

import type { ReactNode } from "react";
import FallbackImage from "../../../../shared/components/FallbackImage";
import { workbenchFreeRanges, workbenchSlotUsers, workbenchUnusedVersions } from "../../../../../domain/workbench";
import type { WorkbenchActions } from "../../../WorkbenchFacade";
import type {
  LibraryDialogRow,
  LibraryDialogState,
  LibraryPreview,
  LibraryResolvedModel,
  LibrarySlotFilter,
  LibrarySlotUser,
  LibrarySlotView,
} from "./libraryTypes";
import {
  SEARCH,
  TICK,
  buildLibrarySlotRows,
  dateOf,
  loadedPresetOf,
  number3,
  slotCounting,
  versionInfo,
} from "./libraryModel";
import LibraryMeter from "./LibraryMeter";

const FILTER_KEYS = ["all", "captures", "irs", "free", "here", "none", "spare"] as const;
type FilterKey = (typeof FILTER_KEYS)[number];
const FILTER_LABELS: Record<FilterKey, string> = {
  all: "In use",
  captures: "Captures",
  irs: "IRs",
  free: "Free",
  here: "This preset",
  none: "None found",
  spare: "Unused versions",
};
type SlotShow = (row: LibrarySlotView) => boolean;
const SHOWS: Record<FilterKey, SlotShow> = {
  all: () => true,
  captures: (row) => row.kind === "capture",
  irs: (row) => row.kind === "ir",
  free: () => false,
  here: (row) => row.here,
  none: (row) => !row.here && !row.users.length,
  spare: (row) => workbenchUnusedVersions([row]).length > 0,
};
const slotShow = (filter: string): SlotShow => SHOWS[filter as FilterKey] || SHOWS.all;

function slotBadge(row: LibrarySlotView): [string, string] {
  if (workbenchUnusedVersions([row]).length) return ["Unused version", "spare"];
  if (row.here) return ["This preset" + (row.users.length ? " + " + row.users.length + " more" : ""), "now"];
  return [row.users.length ? row.users.length + " preset" + (row.users.length === 1 ? "" : "s") : "None found", ""];
}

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
  const [words, cls] = slotBadge(row);
  const version = versionInfo(row.version);
  return (
    <div className={"r" + (selected ? " on" : "")} onClick={() => act.libSet?.({ slotSelected: row.slot })}>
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
      <span className="no">{row.slot}</span>
      <FallbackImage urls={row.pictureUrls} small loading="lazy" alt="" />
      <b>{row.name}</b>
      <span className="kind">
        <i style={{ background: row.kind === "ir" ? "#f23091" : "#b070e0" }} />
        {row.kind === "ir" ? "IR" : "Capture" + (version && row.version !== "original" ? " · " + version.name : "")}
      </span>
      <span
        className={"use " + cls}
        title={[row.here ? "The loaded preset" : "", ...row.users.map((user) => number3(user.preset) + " " + user.name)]
          .filter(Boolean)
          .join("\n")}
      >
        {words}
      </span>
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
    </div>
  );
}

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
  const addFree = (number: number, to: number): void => {
    if (!q && ["all", "free"].includes(slot.filter))
      list.push(<FreeRangeRow key={"free" + number} from={number} to={to} />);
  };
  for (let number = 1; number <= 127; number++) {
    const to = starts.get(number);
    if (to !== undefined) {
      addFree(number, to);
      number = to;
      continue;
    }
    const row = slotRows.find((item) => item.slot === number);
    if (!row || slot.filter === "free" || !match(row)) continue;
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
  return list;
}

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

function SlotHead({
  model,
  slotRows,
  spare,
  checked,
  clearing,
  act,
  openDialog,
}: {
  model: LibraryResolvedModel;
  slotRows: LibrarySlotView[];
  spare: LibrarySlotView[];
  checked: Set<number>;
  clearing: Set<number>;
  act: Partial<WorkbenchActions>;
  openDialog: (dialog: LibraryDialogState) => void;
}) {
  const slot = model.slot;
  const picked = slotRows.filter((row) => checked.has(row.slot));
  return (
    <div className="head">
      <div className="libtabs">
        {model.tabs.map((tabButton) => (
          <button
            key={tabButton.key}
            className={model.tab === tabButton.key ? "on" : ""}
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
          placeholder="Search the slots"
          spellCheck={false}
          value={slot.query || ""}
          onChange={(event) => act.libSet?.({ slotQuery: event.target.value })}
        />
      </label>
      <span className="sp" />
      <span className="many">
        {picked.length ? (
          <button
            className="btn danger"
            disabled={clearing.size > 0}
            onClick={() => openDialog({ kind: "clear", rows: picked })}
          >
            🗑 Clear {picked.length} selected…
          </button>
        ) : null}
        {spare.length ? (
          <button
            className="btn"
            disabled={clearing.size > 0}
            onClick={() => openDialog({ kind: "clearUnused", rows: spare })}
            title="Empty the slots holding a Pedal, Light or Lighter version that no preset uses. The versions stay on this PC."
          >
            Clear unused versions ({spare.length})…
          </button>
        ) : null}
      </span>
    </div>
  );
}

function SlotPreview({
  previewName,
  previewOurs,
  previewPlaying,
  clearing,
  act,
  openDialog,
  previewRow,
}: {
  previewName?: string;
  previewOurs: LibraryPreview | null;
  previewPlaying: boolean;
  clearing: Set<number>;
  act: Partial<WorkbenchActions>;
  openDialog: (dialog: LibraryDialogState) => void;
  previewRow: LibraryDialogRow | null;
}) {
  return (
    <div className={"pv128" + (previewName && !previewPlaying ? " left" : "")}>
      <div className="n num">128</div>
      <div>
        {!previewName ? (
          <>
            <b>Preview slot · empty</b>
            <small>Previews play from this slot.</small>
          </>
        ) : previewPlaying ? (
          <>
            <b>Preview slot · a preview is playing</b>
            <small>“{previewName}” is on a block of the loaded preset right now.</small>
          </>
        ) : previewOurs ? (
          <>
            <b>Preview slot · holds a preview that was left behind</b>
            <small>
              “{previewName}”, from a preview on {dateOf(previewOurs.when)} that never ended. It is one of ours, so the
              next preview replaces it without asking.
            </small>
          </>
        ) : (
          <>
            <b>Preview slot · holds something with no record of ours</b>
            <small>
              HX Edit Unbound has no record of putting “{previewName}” in slot 128. Previews play from this slot, so the
              next one asks before it replaces it.
            </small>
          </>
        )}
      </div>
      {previewName && !previewPlaying ? (
        <button
          className="btn sm"
          disabled={clearing.has(128)}
          onClick={() => {
            if (previewOurs && !previewOurs.onBlock) {
              act.libClear?.([128]);
              return;
            }
            if (previewRow) openDialog({ kind: "clear", rows: [previewRow] });
          }}
        >
          {previewOurs && !previewOurs.onBlock ? "Clear it now" : "Clear it…"}
        </button>
      ) : (
        <span />
      )}
    </div>
  );
}

function SlotHeroBody({ slot }: { slot: LibrarySlotView }) {
  return (
    <div className="body">
      <h3>
        {slot.name}
        <span>slot {slot.slot}</span>
      </h3>
      <div className="facts">
        <span>Kind</span>
        <b>
          {slot.kind === "ir"
            ? "Impulse response (IR)"
            : "NAM capture" + (slot.libRow ? " · " + String(slot.libRow.gearLabel).toLowerCase() : "")}
        </b>
        <span>In your library</span>
        <b>{slot.kind === "ir" ? "No (a plain IR)" : slot.libRow ? "Yes, on this PC" : "Not found on this PC"}</b>
        <span>Used by</span>
        <ul>
          {slot.here ? <li>The loaded preset</li> : null}
          {slot.users.map((user) => (
            <li key={user.setlist + ":" + user.preset}>
              {number3(user.preset)} {user.name}
            </li>
          ))}
          {!slot.here && !slot.users.length ? <li>None found</li> : null}
        </ul>
        <span>Last checked</span>
        <b>each preset when it was last opened here</b>
      </div>
      <div className="saywhat">
        <b>Clear</b> empties the slot on the Floor.{" "}
        {slot.libRow
          ? "The capture stays in your library on this PC, so you can put it back. "
          : slot.kind === "ir"
            ? "HX Edit Unbound keeps no copy of a plain IR. "
            : ""}
        Presets that use slot {slot.slot} play nothing through that block until the slot is filled again.
      </div>
    </div>
  );
}

function SlotHeroFoot({
  slot,
  act,
  clearing,
  openDialog,
}: {
  slot: LibrarySlotView;
  act: Partial<WorkbenchActions>;
  clearing: Set<number>;
  openDialog: (dialog: LibraryDialogState) => void;
}) {
  return (
    <div className="foot">
      <button
        className="btn"
        disabled={!slot.libRow}
        title={slot.libRow ? "The capture in the NAM library" : "Not a capture of the library on this PC"}
        onClick={() => act.libShowCapture?.(slot.libRow && slot.libRow.id)}
      >
        Show in the library
      </button>
      <span className="sp" />
      <button
        className="btn danger"
        disabled={slot.here || clearing.size > 0}
        onClick={() => openDialog({ kind: "clear", rows: [slot] })}
      >
        🗑 Clear slot {slot.slot}…
      </button>
    </div>
  );
}

function SlotHero({
  selectedSlot,
  catalog,
  act,
  clearing,
  openDialog,
}: {
  selectedSlot: LibrarySlotView | null;
  catalog: LibraryResolvedModel["catalog"];
  act: Partial<WorkbenchActions>;
  clearing: Set<number>;
  openDialog: (dialog: LibraryDialogState) => void;
}) {
  if (!selectedSlot)
    return (
      <>
        <div />
        <div className="body">Nothing on the Floor yet.</div>
      </>
    );
  return (
    <>
      <div
        className="hero"
        style={{
          backgroundImage:
            catalog.scenes && catalog.scenes.studio ? 'url("' + catalog.scenes.studio.small?.picture + '")' : "",
        }}
      >
        <FallbackImage urls={selectedSlot.pictureUrls} alt="" />
      </div>
      <SlotHeroBody slot={selectedSlot} />
      <SlotHeroFoot slot={selectedSlot} act={act} clearing={clearing} openDialog={openDialog} />
    </>
  );
}

function SlotFilters({
  model,
  counts,
  counting,
  act,
}: {
  model: LibraryResolvedModel;
  counts: Record<FilterKey, number>;
  counting: { captures: number; irs: number; used: number };
  act: Partial<WorkbenchActions>;
}) {
  return (
    <aside className="lf">
      <h5>{model.demo ? "Demo slots" : "Floor slots"}</h5>
      {FILTER_KEYS.map((key) => (
        <span key={key} style={{ display: "contents" }}>
          {key === "here" ? <h5>Used by</h5> : null}
          <button
            className={"fr" + (model.slot.filter === key ? " on" : "")}
            onClick={() => act.libSet?.({ slotFilter: key })}
          >
            <span>{FILTER_LABELS[key]}</span>
            <em className="num">{counts[key]}</em>
          </button>
        </span>
      ))}
      <span className="grow" />
      <LibraryMeter
        captures={counting.captures}
        irs={counting.irs}
        caption={
          model.demo
            ? "Captures and IRs share 128 demo slots."
            : "Captures and IRs share the Floor’s 128 IR slots. Who uses a slot is known only for presets opened in this editor."
        }
      />
    </aside>
  );
}

export default function LibrarySlotsTab({
  model,
  act,
  openDialog,
}: {
  model: LibraryResolvedModel;
  act: Partial<WorkbenchActions>;
  openDialog: (dialog: LibraryDialogState) => void;
}) {
  const state = model.state;
  const slot = model.slot;
  const slotRows = buildLibrarySlotRows(state, model.catalog, model.library, model.usage);
  const spare = workbenchUnusedVersions(slotRows) as unknown as LibrarySlotView[];
  const counting = slotCounting(state);
  const selectedSlot = slotRows.find((row) => row.slot === slot.selected) || null;
  const checked = new Set(slot.checked || []);
  const clearing = new Set(state.clearing || []);
  const counts: Record<FilterKey, number> = {
    all: slotRows.length + (state.slot128 ? 1 : 0),
    captures: slotRows.filter(SHOWS.captures).length,
    irs: slotRows.filter(SHOWS.irs).length,
    free: 127 - slotRows.length,
    here: slotRows.filter(SHOWS.here).length,
    none: slotRows.filter(SHOWS.none).length,
    spare: spare.length,
  };
  const previewName = state.slot128 ? state.slot128.name : undefined;
  const previewOurs = previewName ? model.previews.find((preview) => preview.name === previewName) || null : null;
  const previewPlaying = (state.blocks || []).some((block) => block.slot === 128);
  const previewRow: LibraryDialogRow | null = previewName
    ? {
        slot: 128,
        name: previewName,
        kind: previewOurs ? "preview" : "other",
        users: workbenchSlotUsers(model.usage, 128, loadedPresetOf(state)) as LibrarySlotUser[],
        here: false,
        libRow: null,
      }
    : null;
  return (
    <div className="fs">
      <SlotFilters model={model} counts={counts} counting={counting} act={act} />
      <div className="main">
        <SlotHead
          model={model}
          slotRows={slotRows}
          spare={spare}
          checked={checked}
          clearing={clearing}
          act={act}
          openDialog={openDialog}
        />
        <SlotPreview
          previewName={previewName}
          previewOurs={previewOurs}
          previewPlaying={previewPlaying}
          clearing={clearing}
          act={act}
          openDialog={openDialog}
          previewRow={previewRow}
        />
        <div className="rows">
          <div className="r h">
            {[...["", "Slot", "", "Name", "Kind", "Used by", ""]].map((word, index) => (
              <span key={index}>{word}</span>
            ))}
          </div>
          <SlotList
            model={model}
            slotRows={slotRows}
            checked={checked}
            clearing={clearing}
            act={act}
            openDialog={openDialog}
          />
        </div>
      </div>
      <aside className="side">
        <SlotHero
          selectedSlot={selectedSlot}
          catalog={model.catalog}
          act={act}
          clearing={clearing}
          openDialog={openDialog}
        />
      </aside>
    </div>
  );
}
