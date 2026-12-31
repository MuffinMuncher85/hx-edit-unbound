// The library detail's Versions panel: the original and lighter versions, their Floor place, Hear and training.

import type { WorkbenchActions } from "../../../WorkbenchFacade";
import type {
  LibraryCaptureRow,
  LibraryDialogState,
  LibraryFloorStatus,
  LibraryListenStatus,
  LibraryVersion,
  LibraryVersionsData,
} from "./libraryTypes";
import {
  blockSlotsOf,
  loadedPresetOf,
  versionInfo,
  versionNotYet,
  versionPlace,
  versionShare,
  versionVerdict,
} from "./libraryModel";
import type { AskVersion, VersionContext, VersionFacts } from "./libraryVersionTypes";
import VersionActions from "./LibraryVersionActions";
import { VersionMakers, VersionTools } from "./LibraryVersionPanels";
import VersionChangeNotice from "../../VersionChangeNotice";

/** Implements the `factsForVersion` helper in the library versions module. */
function factsForVersion(version: LibraryVersion, ctx: VersionContext): VersionFacts | null {
  const info = versionInfo(version.key);
  if (!info) return null;
  const { row, data, fs, connected, listening, source, onBlock } = ctx;
  const reason = versionNotYet(fs, version.key);
  const place = versionPlace(row, version.key, data.usage, ctx.loadedPreset, ctx.blockSlots);
  const side = listening ? (listening.running ? listening.which : listening.playing) : undefined;
  const active =
    !!listening &&
    (version.key === "original" ? side === "original" : listening.key === version.key && side === "pedal");
  const hasVersion =
    version.key === "original"
      ? (row.versions || []).some((item) => versionInfo(item.key) && !versionNotYet(fs, item.key))
      : !reason;
  return {
    info,
    reason,
    verdict: versionVerdict(version.key, version),
    place,
    active,
    showHear: connected && Boolean(source),
    showUse: connected && (onBlock === version.key || hasVersion),
    meta: versionShare(fs, version.key),
  };
}

/** Implements the `VersionRow` helper in the library versions module. */
function VersionRow({
  version,
  ctx,
  act,
  ask2,
}: {
  version: LibraryVersion;
  ctx: VersionContext;
  act: Partial<WorkbenchActions>;
  ask2: AskVersion;
}) {
  const facts = factsForVersion(version, ctx);
  if (!facts) return null;
  const { info, reason, verdict, place, meta } = facts;
  const { connected, busy, plays, onBlock } = ctx;
  const error = typeof version.error === "number" && Number.isFinite(version.error) ? version.error : null;
  return (
    <div
      className={
        "ver" + (version.key === plays ? " on" : "") + (connected && version.key === onBlock ? " playing" : "")
      }
    >
      <button
        className="rd"
        disabled={!connected || busy || !!reason}
        title={
          reason || "Put on the Floor uses the " + (version.key === "original" ? "original" : info.name) + " version"
        }
        onClick={() => {
          if (version.key !== plays && connected) ask2("versionDefault", version.key);
        }}
      />
      <div
        title={info.detail + (error !== null ? " Error " + (100 * error).toFixed(1) + "% against the original." : "")}
      >
        <b>{info.name}</b>
        <small>
          {verdict}
          {reason ? " · " + reason.toLowerCase() : ""}
        </small>
        <small
          className={"vplace" + (place.slots.length ? " floor" : "")}
          title={
            place.slots.length
              ? "Presets opened in this editor that use " +
                (place.slots.length === 1 ? "this slot" : "these slots") +
                "; presets not opened here are not known."
              : "Kept in the library on this PC. Put on block puts it on the Floor."
          }
        >
          {place.text}
        </small>
      </div>
      <em>{meta}</em>
      <VersionActions version={version} facts={facts} ctx={ctx} act={act} ask2={ask2} />
    </div>
  );
}

/** Implements the `VersionNotes` helper in the library versions module. */
function VersionNotes({
  row,
  fs,
  connected,
  source,
  listening,
  connectNote,
  act,
}: {
  row: LibraryCaptureRow;
  fs: LibraryFloorStatus;
  connected: boolean;
  source: string | null;
  listening: LibraryListenStatus | null;
  connectNote: string;
  act: Partial<WorkbenchActions>;
}) {
  return (
    <>
      {connectNote ? <span className="note2">{connectNote}</span> : null}
      {connected && source === "" && !listening ? (
        <div className="btnrow">
          <span className="note2">Hear needs a recording of your guitar, once.</span>
          <button className="linkish" onClick={() => act.setView?.("open", "level")}>
            Record it in Levels
          </button>
        </div>
      ) : null}
      {listening && (listening.running || (listening.error && !String(fs.text || "").includes(listening.error))) ? (
        <span className="note2">
          {listening.running
            ? "Rendering your " +
              (listening.source || "guitar") +
              " recording through the original and the " +
              (listening.label || "version") +
              "…"
            : listening.error || ""}
        </span>
      ) : null}
      {row.canTrain === false ? (
        <span className="note2">
          This kept capture is a converted WAV: its original .nam file is needed to make a lighter version.
        </span>
      ) : null}
    </>
  );
}

/** Implements the `VersionProgress` helper in the library versions module. */
function VersionProgress({
  row,
  data,
  act,
}: {
  row: LibraryCaptureRow;
  data: LibraryVersionsData;
  act: Partial<WorkbenchActions>;
}) {
  const optimize = data.optimize;
  return (
    <>
      {optimize && data.optimizeRunning ? (
        <div className="btnrow">
          <span className="note2">
            Making a {versionInfo(optimize.key)?.name || "Pedal"} version… step {optimize.step || 0} of{" "}
            {optimize.steps || 400}
          </span>
          <button className="btn sm" onClick={() => act.libAsk?.("levels", { do: "optimizeCancel" })}>
            Cancel
          </button>
        </div>
      ) : optimize && optimize.error && optimize.id === row.id ? (
        <span className="note2">Could not make the version: {optimize.error}</span>
      ) : null}
      {data.lightText ? (
        <div className="btnrow">
          <span className="note2">{data.lightText}</span>
          {data.lightRunning ? (
            <button className="btn sm" onClick={() => act.libAsk?.("levels", { do: "lightCancel" })}>
              Cancel
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/** Implements the `LibraryVersions` helper in the library versions module. */
export default function LibraryVersions({
  row,
  data,
  act,
  openDialog,
}: {
  row: LibraryCaptureRow;
  data: LibraryVersionsData;
  act: Partial<WorkbenchActions>;
  openDialog: (dialog: LibraryDialogState) => void;
}) {
  const fs = data.floorStatus || {};
  const connected = !!fs.navigation && data.session === "open",
    busy = !!fs.busy;
  const listening = fs.listen && fs.listen.id === row.id ? fs.listen : null;
  const source = typeof fs.listen_source === "string" ? fs.listen_source : null;
  const loadedPreset = loadedPresetOf(data.state);
  const blockSlots = blockSlotsOf(data.state);
  const onBlock = (() => {
    const slot = fs.block_slot,
      model = fs.block_model,
      slots = row.versionSlots || {};
    if (typeof slot !== "number" || !Number.isInteger(slot)) return null;
    const version =
      model === "HD2_AmpNAMPedal"
        ? "pedal"
        : model === "HD2_AmpNAMLite16"
          ? "light16"
          : model === "HD2_AmpNAMLite14"
            ? "light14"
            : null;
    if (version) return (slots[version] || []).includes(slot) ? version : null;
    return model === "HD2_AmpNAMLite" && (row.irSlots || []).includes(slot) ? "original" : null;
  })();
  const chosen = row.defaultVersion || "original";
  const plays = chosen !== "original" && versionNotYet(fs, chosen) ? "original" : chosen;
  /** Implements the `ask2` helper in the library versions module. */
  const ask2: AskVersion = (doing, key) => act.libAsk?.("levels", { do: doing, arg: row.id, key });
  const versions: LibraryVersion[] = [
    { key: "original" },
    ...(row.versions || []).filter((version) => versionInfo(version.key)),
  ];
  const connectNote = !connected
    ? data.session === "asking"
      ? "Connecting to HX Edit…"
      : "Making, hearing and choosing versions need the connection to HX Edit."
    : "";
  const ctx: VersionContext = {
    row,
    data,
    fs,
    connected,
    busy,
    source,
    listening,
    onBlock,
    plays,
    loadedPreset,
    blockSlots,
  };
  return (
    <div style={{ display: "grid", gap: 7 }}>
      <VersionChangeNotice />
      <h5>Versions · {data.demo ? "demo uses the selected one" : "Put on the Floor uses the ticked one"}</h5>
      <div className="vers">
        {versions.map((version) => (
          <VersionRow key={version.key} version={version} ctx={ctx} act={act} ask2={ask2} />
        ))}
      </div>
      <VersionNotes
        row={row}
        fs={fs}
        connected={connected}
        source={source}
        listening={listening}
        connectNote={connectNote}
        act={act}
      />
      <VersionTools data={data} fs={fs} act={act} />
      <VersionMakers row={row} fs={fs} data={data} openDialog={openDialog} />
      <VersionProgress row={row} data={data} act={act} />
    </div>
  );
}
