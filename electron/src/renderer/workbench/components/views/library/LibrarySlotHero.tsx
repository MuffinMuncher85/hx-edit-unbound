// The library view's Floor slot detail: the selected slot's hero picture, facts and actions.

import FallbackImage from "../../../../shared/components/FallbackImage";
import type { WorkbenchActions } from "../../../WorkbenchFacade";
import type { LibraryDialogState, LibraryResolvedModel, LibrarySlotView } from "./libraryTypes";
import { number3 } from "./libraryModel";

/** Implements the `SlotHeroUsedBy` helper in the library slot hero module. */
function SlotHeroUsedBy({ slot }: { slot: LibrarySlotView }) {
  return (
    <ul>
      {slot.here ? <li>The loaded preset</li> : null}
      {slot.users.map((user) => (
        <li key={user.setlist + ":" + user.preset}>
          {number3(user.preset)} {user.name}
        </li>
      ))}
      {!slot.here && !slot.users.length ? <li>None found</li> : null}
    </ul>
  );
}

/** Implements the `SlotHeroBody` helper in the library slot hero module. */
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
        <SlotHeroUsedBy slot={slot} />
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

/** Implements the `SlotHeroFoot` helper in the library slot hero module. */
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

/** Implements the `SlotHeroEmpty` helper in the library slot hero module. */
function SlotHeroEmpty() {
  return (
    <>
      <div />
      <div className="body">Nothing on the Floor yet.</div>
    </>
  );
}

/** Implements the `SlotHero` helper in the library slot hero module. */
export default function SlotHero({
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
  if (!selectedSlot) return <SlotHeroEmpty />;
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
