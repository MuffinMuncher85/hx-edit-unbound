// The library detail's Floor actions: put the capture on the selected block, preview it, or pick a slot to replace.

import { useState, useSyncExternalStore } from "react";
import type { WorkbenchActions } from "../../../WorkbenchFacade";
import type { LibraryCaptureRow, LibraryDialogState, LibraryExpandedModel, LibraryReplaceEntry } from "./libraryTypes";
import { firmwareOperationView } from "../../../services/FirmwareOperationService";
import { captureStorageAction, defaultCaptureKind } from "../../../services/CaptureLibraryModels";
import { toggleCapturePreview } from "../../../services/TonePreviewService";

/** Implements the `ReplacePicker` helper in the library floor actions module. */
function ReplacePicker({
  taken,
  busy,
  data,
  act,
}: {
  taken: LibraryReplaceEntry[];
  busy: boolean;
  data: LibraryExpandedModel;
  act: Partial<WorkbenchActions>;
}) {
  const last = taken[taken.length - 1];
  const [slot, setSlot] = useState(last ? last[0] : 0);
  if (!last) return null;
  const chosen = taken.find((entry) => entry[0] === slot) || last;
  return (
    <>
      <span className="note2">Every slot on the Floor is taken. Choose one to replace:</span>
      <div className="btnrow">
        <select className="lvpick" value={slot} onChange={(event) => setSlot(Number(event.target.value))}>
          {taken.map(([number, name, users]) => (
            <option key={number} value={number}>
              Slot {number} · {name}
              {users && users.length
                ? " · used by " + users.length + (users.length === 1 ? " preset" : " presets")
                : ""}
            </option>
          ))}
        </select>
        <button
          className="btn danger"
          disabled={busy}
          onClick={async () => {
            const users = chosen[2] || [];
            if (
              !(await data.confirm(
                "Replace what is in slot " +
                  slot +
                  " (" +
                  chosen[1] +
                  ") with this capture?" +
                  (users.length
                    ? " Presets that use it lose it: " +
                      users.slice(0, 8).join(", ") +
                      (users.length > 8 ? " and " + (users.length - 8) + " more" : "") +
                      ". Presets not opened in this editor are not checked."
                    : ""),
                "Replace",
              ))
            )
              return;
            act.libAsk?.("levels", { do: "replace", arg: slot });
          }}
        >
          Replace
        </button>
      </div>
    </>
  );
}

/** Implements the `LibraryFloorActions` helper in the library floor actions module. */
export default function LibraryFloorActions({
  row,
  data,
  act,
  openDialog,
}: {
  row: LibraryCaptureRow;
  data: LibraryExpandedModel;
  act: Partial<WorkbenchActions>;
  openDialog: (dialog: LibraryDialogState) => void;
}) {
  const fs = data.floorStatus || {};
  const busy = !!fs.busy,
    trial = fs.trial !== null && fs.trial !== undefined;
  const capability = useSyncExternalStore(
    firmwareOperationView.subscribe,
    firmwareOperationView.capabilitySnapshot,
    firmwareOperationView.capabilitySnapshot,
  );
  const storage = captureStorageAction(capability, defaultCaptureKind(row.defaultVersion || "original"));
  const current = capability.status === "current";
  const verified = ["verified", "partial"].includes(row.slotState) && (row.irSlots || []).length;
  const pending = (row.pendingSlots || []).length > 0;
  if (!fs.navigation && data.session !== "open") {
    return (
      <div style={{ display: "grid", gap: 8 }}>
        <h5>{data.demo ? "In demo memory" : "On the Floor"}</h5>
        <span className="note2">
          {data.session
            ? "Connecting to HX Edit…"
            : "Not connected to HX Edit: the Floor actions are not available. Open the library again to retry."}
        </span>
      </div>
    );
  }
  const taken = Array.isArray(fs.replace) ? fs.replace : [];
  const first = taken[0];
  const replace128 = taken.length === 1 && first && first[0] === 128 ? first : null;
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <h5>{data.demo ? "In demo memory" : "On the Floor"}</h5>
      <div className="btnrow">
        <button
          className="btn pri"
          disabled={busy || !fs.can_install || pending || (current && !storage.available)}
          title={
            pending
              ? "It is still being checked on the Floor."
              : !fs.can_install
                ? trial
                  ? "End the preview first."
                  : "Select a NAM block in the chain first (Back to the chain), then come back."
                : current && !storage.available
                  ? storage.reason || "This capture cannot be put on the Floor."
                  : verified
                    ? "Put this capture (already in slot " +
                      row.irSlots.join(", ") +
                      ") on the selected NAM block. The preset is not saved."
                    : "Load it into the lowest empty slot of the Floor and put it on the selected NAM block. The preset is not saved."
          }
          onClick={() => act.libAsk?.("levels", { do: verified ? "use" : "load", arg: row.id })}
        >
          {current && storage.available && !verified
            ? storage.label
            : verified
              ? data.demo
                ? "Use on selected block"
                : "Use on the selected block"
              : data.demo
                ? "Add to demo chain"
                : "Put on the Floor"}
        </button>
        <button
          className="btn"
          disabled={busy || (!trial && !fs.can_audition)}
          title={
            trial
              ? "Put the selected block back as it was"
              : fs.can_audition
                ? "Try it on the selected NAM block in User IR 128. Nothing is kept until you put it on the Floor."
                : "Select a NAM block in the chain first."
          }
          onClick={() => act.libAsk && toggleCapturePreview(act.libAsk, row.id, trial)}
        >
          {trial ? "End preview" : data.demo ? "Preview (no audio)" : "Preview"}
        </button>
      </div>
      {!busy && !trial && current && !storage.available ? (
        <span className="note2">{storage.reason || "This capture cannot be put on the Floor."}</span>
      ) : null}
      {!busy && !trial && !fs.can_install && !fs.can_audition ? (
        <span className="note2">
          Put on the Floor and Preview work on the NAM block selected in the chain. Select one there (Back to the
          chain), then come back.
        </span>
      ) : null}
      {replace128 ? (
        <>
          <span className="note2">
            Slot 128 holds {String(replace128[1] || "something")}. HX Edit Unbound has no record of putting it there.
          </span>
          <button
            className="btn danger"
            disabled={busy}
            onClick={() => openDialog({ kind: "replace128", name: String(replace128[1] || "something") })}
          >
            Replace it and preview
          </button>
        </>
      ) : taken.length ? (
        <ReplacePicker taken={taken} busy={busy} data={data} act={act} />
      ) : null}
      {fs.text ? <span className="note2">{fs.text}</span> : null}
    </div>
  );
}
