// The library view's modal dialogs: clearing Floor slots, the preview slot, lighter versions and the training tools.

import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { createPortal } from "react-dom";
import type {
  LibraryAsk,
  LibraryCaptureRow,
  LibraryDialogRow,
  LibraryDialogState,
  LibraryFloorStatus,
  LibrarySlotUser,
} from "./libraryTypes";
import { DOWNLOAD, loadOr, number3, unitShare, versionInfo } from "./libraryModel";

function Dialog({
  children,
  onClose,
  className = "",
}: {
  children?: ReactNode;
  onClose: () => void;
  className?: string;
}) {
  useEffect(() => {
    const key = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  }, [onClose]);
  return createPortal(
    <div
      className="modal"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={className}>{children}</div>
    </div>,
    document.body,
  );
}

const userKey = (user: LibrarySlotUser): string => String(user.setlist) + ":" + String(user.preset);

function ClearRowsUsers({
  users,
  one,
  inLib,
  slot,
}: {
  users: LibrarySlotUser[];
  one: boolean;
  inLib: number;
  slot: number;
}) {
  if (!users.length) {
    return (
      <p>
        No preset opened in this editor uses {one ? "it" : "them"}; presets not opened here are not known. Undo does not
        bring a cleared slot back.
      </p>
    );
  }
  return (
    <>
      <ul>
        {users.slice(0, 40).map((user) => (
          <li key={userKey(user)}>
            <i />
            <b>
              {number3(user.preset)} {user.name}
              {user.setlist !== null ? " (" + user.setlist + ")" : ""}
            </b>
            <span>uses {one ? "this slot" : "one of them"}</span>
          </li>
        ))}
      </ul>
      <p>
        {users.length === 1 ? "That preset plays" : "Those " + users.length + " presets play"} nothing through that
        block until {one ? "slot " + slot + " is" : "the slots are"} filled again. Undo does not bring a cleared slot
        back: you would put {inLib ? "the capture on the Floor again from the library" : "it on the Floor again"}. Only
        presets opened in this editor are known.
      </p>
    </>
  );
}

function ClearRowsDialog({
  rows,
  onClose,
  onClear,
}: {
  rows: LibraryDialogRow[];
  onClose: () => void;
  onClear: () => void;
}) {
  const first = rows[0];
  if (!first) return null;
  const one = rows.length === 1;
  const users = [
    ...new Map(rows.flatMap((row) => row.users || []).map((user) => [userKey(user), user] as const)).values(),
  ];
  const inLib = rows.filter((row) => row.libRow || (row.kind === "capture" && row.inLibrary)).length;
  const named = rows.map((row) => row.name || "Slot " + row.slot);
  return (
    <Dialog onClose={onClose} className="ask3">
      <h4>{one ? "Clear slot " + first.slot + " on the Floor?" : "Clear " + rows.length + " slots on the Floor?"}</h4>
      <p>
        {named.slice(0, 6).map((name, index) => (
          <span key={index}>
            {index ? ", " : ""}
            <b>{name}</b>
          </span>
        ))}
        {named.length > 6 ? " and " + (named.length - 6) + " more" : ""}
        {(one ? " is" : " are") + " taken off the Floor. "}
        {inLib === rows.length
          ? (one ? "It stays" : "They stay") + " in your library on this PC."
          : inLib
            ? "The captures stay in your library on this PC; HX Edit Unbound keeps no copy of the plain IRs."
            : "HX Edit Unbound keeps no copy of " + (one ? "it" : "them") + " on this PC."}
      </p>
      <ClearRowsUsers users={users} one={one} inLib={inLib} slot={first.slot} />
      <div className="btnrow">
        <button className="btn" onClick={onClose}>
          Keep {one ? "it" : "them"}
        </button>
        <span className="sp" />
        <button className="btn danger fill" onClick={onClear}>
          {one ? "Clear slot " + first.slot : "Clear " + rows.length + " slots"}
        </button>
      </div>
    </Dialog>
  );
}

function ClearUnusedDialog({
  rows,
  onClose,
  onClear,
}: {
  rows: LibraryDialogRow[];
  onClose: () => void;
  onClear: () => void;
}) {
  const first = rows[0];
  if (!first) return null;
  const one = rows.length === 1;
  return (
    <Dialog onClose={onClose} className="ask3">
      <h4>
        {one ? "Clear the unused version in slot " + first.slot + "?" : "Clear " + rows.length + " unused versions?"}
      </h4>
      <ul>
        {rows.map((row) => {
          const info = versionInfo(row.version);
          return (
            <li key={row.slot}>
              <i />
              <b>Slot {row.slot}</b>
              <span>
                {row.name || "Capture"}
                {info && !String(row.name).includes("(" + info.name + ")") ? " · " + info.name : ""}
              </span>
            </li>
          );
        })}
      </ul>
      <p>
        No preset opened in this editor uses {one ? "it" : "them"}; presets not opened here are not known.
        {one ? " The version stays" : " The versions stay"} in your library on this PC, so Put on block puts{" "}
        {one ? "it" : "one"} back.
      </p>
      <div className="btnrow">
        <button className="btn" onClick={onClose}>
          Keep {one ? "it" : "them"}
        </button>
        <span className="sp" />
        <button className="btn danger fill" onClick={onClear}>
          {one ? "Clear slot " + first.slot : "Clear " + rows.length + " slots"}
        </button>
      </div>
    </Dialog>
  );
}

function Replace128Dialog({ name, onClose, onGo }: { name: string; onClose: () => void; onGo: () => void }) {
  return (
    <Dialog onClose={onClose} className="ask3">
      <h4>Slot 128 is in use. Replace it to preview?</h4>
      <p>
        Previews always play from slot 128. Right now it holds <b>{name}</b>. HX Edit Unbound has no record of putting
        it there.
      </p>
      <p>
        Replacing it takes it off the Floor for good. This is asked once for each thing found there, never for a preview
        of our own.
      </p>
      <div className="btnrow">
        <button className="btn" onClick={onClose}>
          Don’t preview
        </button>
        <span className="sp" />
        <button className="btn danger fill" onClick={onGo}>
          Replace it and preview
        </button>
      </div>
    </Dialog>
  );
}

function LighterDialog({
  row,
  fs,
  onClose,
  onOptimize,
  onRemoveTools,
}: {
  row: LibraryCaptureRow;
  fs: LibraryFloorStatus;
  onClose: () => void;
  onOptimize: (key: string) => void;
  onRemoveTools: () => void;
}) {
  const namLoad = loadOr(fs.nam_load, 36);
  const pedalLoad = loadOr(fs.pedal_load, 7.5);
  const lite16Load = loadOr(fs.lite16_load, 27.5);
  const lite14Load = loadOr(fs.lite14_load, 25.5);
  const pedalBlock = fs.pedal_block === true,
    lite16Block = fs.lite16_block === true,
    lite14Block = fs.lite14_block === true;
  const full = unitShare(namLoad) + "%",
    pedalSuits = row.gear === "pedal";
  const share1 = (units: number): string => unitShare(units) + "% of a DSP";
  const option = (key: string, title: string, words: string, enabled: boolean) => {
    const made = (row.versions || []).find((version) => version.key === key);
    return (
      <button
        className="btn"
        disabled={!enabled}
        style={{
          height: "auto",
          display: "grid",
          justifyItems: "start",
          gap: 3,
          padding: "10px 12px",
          textAlign: "left",
          whiteSpace: "normal",
        }}
        onClick={() => onOptimize(key)}
      >
        <b>
          {title}
          {made ? " · made (making it again replaces it)" : ""}
        </b>
        <small className="note2">{words}</small>
      </button>
    );
  };
  return (
    <Dialog onClose={onClose}>
      <p>Make a lighter version of “{row.name}”. The original is kept.</p>
      {option(
        "pedal",
        "Pedal version",
        (pedalSuits ? "" : "Pedal captures only. ") +
          "About 30 seconds. " +
          share1(pedalLoad) +
          " instead of " +
          full +
          ". Very close for boosts and overdrives, not for fuzz. " +
          (pedalBlock ? "Plays in the NAM Pedal block on your Floor." : "Plays once the Floor has the pedal firmware."),
        pedalSuits,
      )}
      {option(
        "light16",
        "Light version",
        "About 10 minutes. Works for any capture. " +
          (lite16Block
            ? share1(lite16Load) + " instead of " + full + ". Plays in the NAM Lite 16 block on your Floor."
            : "Saves nothing on the Floor until a firmware update; then about " +
              share1((namLoad * 29) / 36) +
              " instead of " +
              full +
              "."),
        true,
      )}
      {lite14Block
        ? option(
            "light14",
            "Lighter version",
            "About 10 minutes, like Light, with 2 layers fewer. " +
              share1(lite14Load) +
              " instead of " +
              full +
              ". Plays in the NAM Lite 14 block on your Floor.",
            true,
          )
        : null}
      <div className="btnrow" style={{ justifyContent: "flex-end" }}>
        {fs.tools && fs.tools.ready && fs.tools.removable ? (
          <button
            className="linkish"
            style={{ marginRight: "auto" }}
            onClick={onRemoveTools}
            title="Frees the space. Making a lighter version or Hear downloads them again."
          >
            Remove the training tools (1.4 GB)
          </button>
        ) : null}
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

function LayersDialog({
  row,
  onClose,
  onLight,
}: {
  row: LibraryCaptureRow;
  onClose: () => void;
  onLight: (key: string) => void;
}) {
  const [layers, setLayers] = useState("16");
  const [quality, setQuality] = useState("standard");
  return (
    <Dialog onClose={onClose}>
      <p>
        Train a lighter copy of “{row.name}” that keeps only the first layers, against the capture’s own bigger model
        (the .nam file must hold one).
      </p>
      <div className="btnrow">
        <span className="note2">Layers</span>
        <select className="lvpick" value={layers} onChange={(event) => setLayers(event.target.value)}>
          <option value="23">23 · ~48% DSP · refine</option>
          <option value="20">20 · ~44% DSP</option>
          <option value="16">16 · ~39% DSP</option>
          <option value="14">14 · ~37% DSP</option>
        </select>
        <span className="note2">Training</span>
        <select className="lvpick" value={quality} onChange={(event) => setQuality(event.target.value)}>
          <option value="quick">Quick · ~1.5 min</option>
          <option value="standard">Standard · ~10 min</option>
          <option value="deep">Deep · ~30 min</option>
        </select>
      </div>
      <span className="note2">
        The Light share is an estimate from a Helix LT; the saving needs a firmware that skips the unused layers.
      </span>
      <div className="btnrow" style={{ justifyContent: "flex-end" }}>
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button
          className="btn"
          title="16 layers, Quick: about 1.7 min, for the NAM Lite 16 block"
          onClick={() => onLight("16:quick")}
        >
          Pedal · fast
        </button>
        <button className="btn pri" onClick={() => onLight(layers + ":" + quality)}>
          Train
        </button>
      </div>
    </Dialog>
  );
}

function ToolsDialog({ what, onGo, onDismiss }: { what?: string; onGo: () => void; onDismiss: () => void }) {
  return (
    <Dialog onClose={onDismiss}>
      <p>
        Making lighter versions and hearing them needs the training tools: a one-time download of {DOWNLOAD} (about 1.4
        GB on this PC once installed). It takes a few minutes, then{" "}
        {what === "listen" ? "Hear" : "the version you chose"} starts by itself. The tools are PyTorch and Neural Amp
        Modeler, with helper scripts from helix-lt-nam, and they stay for every capture.
      </p>
      <div className="btnrow" style={{ justifyContent: "flex-end" }}>
        <button className="btn" onClick={onDismiss}>
          Not now
        </button>
        <button className="btn pri" style={{ "--c": "176 112 224" } as CSSProperties} onClick={onGo}>
          Download
        </button>
      </div>
    </Dialog>
  );
}

export function LibraryDialogHost({
  dialog,
  fs,
  onClose,
  onClearRows,
  onAsk,
}: {
  dialog: LibraryDialogState | null;
  fs: LibraryFloorStatus;
  onClose: () => void;
  onClearRows: (rows: LibraryDialogRow[]) => void;
  onAsk: LibraryAsk;
}) {
  if (!dialog) return null;
  if (dialog.kind === "clear")
    return <ClearRowsDialog rows={dialog.rows} onClose={onClose} onClear={() => onClearRows(dialog.rows)} />;
  if (dialog.kind === "clearUnused")
    return <ClearUnusedDialog rows={dialog.rows} onClose={onClose} onClear={() => onClearRows(dialog.rows)} />;
  if (dialog.kind === "replace128") {
    return (
      <Replace128Dialog
        name={dialog.name}
        onClose={onClose}
        onGo={() => {
          onClose();
          onAsk("levels", { do: "replace", arg: 128 });
        }}
      />
    );
  }
  if (dialog.kind === "lighter") {
    return (
      <LighterDialog
        row={dialog.row}
        fs={fs}
        onClose={onClose}
        onOptimize={(key) => {
          onClose();
          onAsk("levels", { do: "optimize", arg: dialog.row.id, key });
        }}
        onRemoveTools={() => {
          onClose();
          onAsk("levels", { do: "toolsRemove" });
        }}
      />
    );
  }
  if (dialog.kind === "layers") {
    return (
      <LayersDialog
        row={dialog.row}
        onClose={onClose}
        onLight={(key) => {
          onClose();
          onAsk("levels", { do: "light", arg: dialog.row.id, key });
        }}
      />
    );
  }
  return (
    <ToolsDialog
      what={dialog.what}
      onDismiss={() => {
        onClose();
        onAsk("levels", { do: "toolsDismiss" });
      }}
      onGo={() => {
        onClose();
        onAsk("levels", { do: "toolsDownload" });
      }}
    />
  );
}
