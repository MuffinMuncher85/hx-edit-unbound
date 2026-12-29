// The library view's preview-slot, lighter-version and training-tools dialogs.

import type { CSSProperties } from "react";
import type { LibraryCaptureRow, LibraryFloorStatus } from "./libraryTypes";
import { DOWNLOAD, loadOr, unitShare } from "./libraryModel";
import Dialog from "./LibraryDialogShell";

/** Implements the `Replace128Dialog` helper in the library version dialogs module. */
export function Replace128Dialog({ name, onClose, onGo }: { name: string; onClose: () => void; onGo: () => void }) {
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

interface LighterLoads {
  namLoad: number;
  pedalLoad: number;
  lite16Load: number;
  lite14Load: number;
}

/** Implements the `lighterLoads` helper in the library version dialogs module. */
function lighterLoads(fs: LibraryFloorStatus): LighterLoads {
  return {
    namLoad: loadOr(fs.nam_load, 36),
    pedalLoad: loadOr(fs.pedal_load, 7.5),
    lite16Load: loadOr(fs.lite16_load, 27.5),
    lite14Load: loadOr(fs.lite14_load, 25.5),
  };
}

/** Implements the `share1` helper in the library version dialogs module. */
const share1 = (units: number): string => unitShare(units) + "% of a DSP";

/** Implements the `pedalOptionWords` helper in the library version dialogs module. */
function pedalOptionWords(row: LibraryCaptureRow, fs: LibraryFloorStatus, loads: LighterLoads): string {
  const full = unitShare(loads.namLoad) + "%";
  return (
    (row.gear === "pedal" ? "" : "Pedal captures only. ") +
    "About 30 seconds. " +
    share1(loads.pedalLoad) +
    " instead of " +
    full +
    ". Very close for boosts and overdrives, not for fuzz. " +
    (fs.pedal_block === true
      ? "Plays in the NAM Pedal block on your Floor."
      : "Plays once the Floor has the pedal firmware.")
  );
}

/** Implements the `light16OptionWords` helper in the library version dialogs module. */
function light16OptionWords(fs: LibraryFloorStatus, loads: LighterLoads): string {
  const full = unitShare(loads.namLoad) + "%";
  return (
    "About 10 minutes. Works for any capture. " +
    (fs.lite16_block === true
      ? share1(loads.lite16Load) + " instead of " + full + ". Plays in the NAM Lite 16 block on your Floor."
      : "Saves nothing on the Floor until a firmware update; then about " +
        share1((loads.namLoad * 29) / 36) +
        " instead of " +
        full +
        ".")
  );
}

/** Implements the `light14OptionWords` helper in the library version dialogs module. */
function light14OptionWords(fs: LibraryFloorStatus, loads: LighterLoads): string {
  const full = unitShare(loads.namLoad) + "%";
  return (
    "About 10 minutes, like Light, with 2 layers fewer. " +
    share1(loads.lite14Load) +
    " instead of " +
    full +
    ". Plays in the NAM Lite 14 block on your Floor."
  );
}

const LIGHTER_OPTION_STYLE: CSSProperties = {
  height: "auto",
  display: "grid",
  justifyItems: "start",
  gap: 3,
  padding: "10px 12px",
  textAlign: "left",
  whiteSpace: "normal",
};

/** Implements the `LighterOption` helper in the library version dialogs module. */
function LighterOption({
  optionKey,
  title,
  words,
  enabled,
  row,
  onOptimize,
}: {
  optionKey: string;
  title: string;
  words: string;
  enabled: boolean;
  row: LibraryCaptureRow;
  onOptimize: (key: string) => void;
}) {
  const made = (row.versions || []).find((version) => version.key === optionKey);
  return (
    <button className="btn" disabled={!enabled} style={LIGHTER_OPTION_STYLE} onClick={() => onOptimize(optionKey)}>
      <b>
        {title}
        {made ? " · made (making it again replaces it)" : ""}
      </b>
      <small className="note2">{words}</small>
    </button>
  );
}

/** Returns the lighter options. */
function LighterOptions({
  row,
  fs,
  onOptimize,
}: {
  row: LibraryCaptureRow;
  fs: LibraryFloorStatus;
  onOptimize: (key: string) => void;
}) {
  const loads = lighterLoads(fs);
  const options = [
    {
      optionKey: "pedal",
      title: "Pedal version",
      words: pedalOptionWords(row, fs, loads),
      enabled: row.gear === "pedal",
    },
    { optionKey: "light16", title: "Light version", words: light16OptionWords(fs, loads), enabled: true },
  ];
  if (fs.lite14_block === true) {
    options.push({
      optionKey: "light14",
      title: "Lighter version",
      words: light14OptionWords(fs, loads),
      enabled: true,
    });
  }
  return (
    <>
      {options.map((option) => (
        <LighterOption key={option.optionKey} {...option} row={row} onOptimize={onOptimize} />
      ))}
    </>
  );
}

/** Implements the `LighterFooter` helper in the library version dialogs module. */
function LighterFooter({
  fs,
  onClose,
  onRemoveTools,
}: {
  fs: LibraryFloorStatus;
  onClose: () => void;
  onRemoveTools: () => void;
}) {
  return (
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
  );
}

/** Implements the `LighterDialog` helper in the library version dialogs module. */
export function LighterDialog({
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
  return (
    <Dialog onClose={onClose}>
      <p>Make a lighter version of “{row.name}”. The original is kept.</p>
      <LighterOptions row={row} fs={fs} onOptimize={onOptimize} />
      <LighterFooter fs={fs} onClose={onClose} onRemoveTools={onRemoveTools} />
    </Dialog>
  );
}

/** Implements the `ToolsDialog` helper in the library version dialogs module. */
export function ToolsDialog({ what, onGo, onDismiss }: { what?: string; onGo: () => void; onDismiss: () => void }) {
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
