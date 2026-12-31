// The library view's Floor slots tab: slot filters, the 1-127 list, preview slot 128 and the selected slot detail.

import type { WorkbenchActions } from "../../../WorkbenchFacade";
import { workbenchSlotUsers, workbenchUnusedVersions } from "../../../../../domain/workbench";
import type {
  LibraryDialogRow,
  LibraryDialogState,
  LibraryPreview,
  LibraryResolvedModel,
  LibrarySlotUser,
  LibrarySlotView,
} from "./libraryTypes";
import { SEARCH, buildLibrarySlotRows, dateOf, loadedPresetOf, slotCounting } from "./libraryModel";
import { FILTER_KEYS, FILTER_LABELS, SHOWS } from "./librarySlotFilters";
import type { FilterKey } from "./librarySlotFilters";
import LibraryMeter from "./LibraryMeter";
import SlotHero from "./LibrarySlotHero";
import SlotList from "./LibrarySlotList";
import { selectAllVisibleSlots } from "../../../services/FloorSlotsSelection";

/** Implements the `SlotHead` helper in the library slots tab module. */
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
  const allShown = selectAllVisibleSlots(slotRows, { filter: slot.filter, query: slot.query || "" });
  const allPicked = allShown.length > 0 && allShown.every((slot) => checked.has(slot));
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
        <button
          className="btn"
          disabled={!allShown.length}
          title="Select every entry the current filter and search show. The loaded preset's slots stay protected."
          onClick={() => act.libSet?.({ checked: allPicked ? [] : allShown })}
        >
          {allPicked ? "Clear selection" : "Select all shown"}
        </button>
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
/** Implements the `SlotPreview` helper in the library slots tab module. */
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
/** Implements the `SlotFilters` helper in the library slots tab module. */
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
/** Implements the `LibrarySlotsTab` helper in the library slots tab module. */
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
