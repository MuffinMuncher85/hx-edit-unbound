// The library detail's Versions panel: the original and lighter versions, their Floor place, Hear and training.

import type { WorkbenchActions } from "../../../WorkbenchFacade";
import type {
  LibraryCaptureRow,
  LibraryDialogState,
  LibraryFloorStatus,
  LibraryListenStatus,
  LibraryVersion,
  LibraryVersionInfo,
  LibraryVersionPlace,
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

interface VersionContext {
  row: LibraryCaptureRow;
  data: LibraryVersionsData;
  fs: LibraryFloorStatus;
  connected: boolean;
  busy: boolean;
  source: string | null;
  listening: LibraryListenStatus | null;
  onBlock: string | null;
  plays: string;
  loadedPreset: { setlist: number; number: number } | null;
  blockSlots: number[];
}

interface VersionFacts {
  info: LibraryVersionInfo;
  reason: string;
  verdict: string;
  place: LibraryVersionPlace;
  active: boolean;
  showHear: boolean;
  showUse: boolean;
  meta: string;
}

type AskVersion = (doing: string, key: string) => void;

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

function HearAction({
  active,
  busy,
  source,
  versionKey,
  info,
  act,
  ask2,
}: {
  active: boolean;
  busy: boolean;
  source: string | null;
  versionKey: string;
  info: LibraryVersionInfo;
  act: Partial<WorkbenchActions>;
  ask2: AskVersion;
}) {
  return (
    <button
      className="btn sm"
      disabled={busy && !active}
      onClick={() => (active ? act.libAsk?.("levels", { do: "listenStop" }) : ask2("listen", versionKey))}
      title={
        active
          ? "Stop playing"
          : "Play your " +
            source +
            " recording through the " +
            (versionKey === "original" ? "original" : info.name + " version") +
            " on this PC, not the Floor."
      }
    >
      {active ? "■ Stop" : "▶ Hear"}
    </button>
  );
}

function UseAction({
  canInstall,
  busy,
  versionKey,
  info,
  ask2,
}: {
  canInstall?: boolean;
  busy: boolean;
  versionKey: string;
  info: LibraryVersionInfo;
  ask2: AskVersion;
}) {
  return (
    <button
      className="btn sm"
      disabled={busy || !canInstall}
      onClick={() => ask2("useVersion", versionKey)}
      title={
        !canInstall
          ? "Select a NAM block in the chain first."
          : "Put the " +
            (versionKey === "original" ? "original" : info.name) +
            " version on the selected block. The preset is not saved."
      }
    >
      Put on block
    </button>
  );
}

function RemoveAction({
  row,
  data,
  place,
  versionKey,
  info,
  busy,
  ask2,
}: {
  row: LibraryCaptureRow;
  data: LibraryVersionsData;
  place: LibraryVersionPlace;
  versionKey: string;
  info: LibraryVersionInfo;
  busy: boolean;
  ask2: AskVersion;
}) {
  return (
    <button
      className="btn sm"
      disabled={busy}
      onClick={async () => {
        const name = versionKey === "original" ? "the original" : "the " + info.name + " version";
        const slotWords = (place.slots.length === 1 ? "slot " : "slots ") + place.slots.join(", ");
        if (
          await data.confirm(
            "Remove " +
              name +
              " of “" +
              row.name +
              "” from the Floor? " +
              slotWords.charAt(0).toUpperCase() +
              slotWords.slice(1) +
              (place.slots.length === 1 ? " is" : " are") +
              " emptied. No preset opened in this editor uses it; presets not opened here are not known. It stays on this PC, so you can put it back.",
            data.demo ? "Remove from demo" : "Remove from Floor",
          )
        )
          ask2("floorRemove", versionKey);
      }}
    >
      {data.demo ? "Remove from demo" : "Remove from Floor"}
    </button>
  );
}

function DeleteAction({
  data,
  versionKey,
  info,
  busy,
  ask2,
}: {
  data: LibraryVersionsData;
  versionKey: string;
  info: LibraryVersionInfo;
  busy: boolean;
  ask2: AskVersion;
}) {
  return (
    <button
      className="vx"
      disabled={busy}
      aria-label={"Delete the " + info.name + " version from this PC"}
      onClick={async () => {
        if (
          await data.confirm(
            "Delete the " + info.name + " version from this PC? The original capture stays, and you can make it again.",
            "Delete version",
          )
        )
          ask2("versionRemove", versionKey);
      }}
    >
      ✕
    </button>
  );
}

function VersionActions({
  version,
  facts,
  ctx,
  act,
  ask2,
}: {
  version: LibraryVersion;
  facts: VersionFacts;
  ctx: VersionContext;
  act: Partial<WorkbenchActions>;
  ask2: AskVersion;
}) {
  const { active, place, showHear, showUse } = facts;
  const { row, data, fs, connected, busy, source, onBlock } = ctx;
  const onBlockHere = connected && onBlock === version.key;
  const hasActions =
    showHear || onBlockHere || showUse || (connected && place.removable) || (connected && version.key !== "original");
  if (!hasActions) return null;
  return (
    <div className="btnrow" style={{ gridColumn: "2 / -1", gap: 6 }}>
      {showHear ? (
        <HearAction
          active={active}
          busy={busy}
          source={source}
          versionKey={version.key}
          info={facts.info}
          act={act}
          ask2={ask2}
        />
      ) : null}
      {onBlockHere ? (
        <span
          className="note2"
          style={{ color: "#7fd48a", fontWeight: 600, alignSelf: "center" }}
          title="The selected block plays this version now."
        >
          ● On the block
        </span>
      ) : showUse ? (
        <UseAction canInstall={fs.can_install} busy={busy} versionKey={version.key} info={facts.info} ask2={ask2} />
      ) : null}
      {connected && place.removable ? (
        <RemoveAction
          row={row}
          data={data}
          place={place}
          versionKey={version.key}
          info={facts.info}
          busy={busy}
          ask2={ask2}
        />
      ) : null}
      {connected && version.key !== "original" ? (
        <DeleteAction data={data} versionKey={version.key} info={facts.info} busy={busy} ask2={ask2} />
      ) : null}
    </div>
  );
}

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

function VersionTools({
  data,
  fs,
  act,
}: {
  data: LibraryVersionsData;
  fs: LibraryFloorStatus;
  act: Partial<WorkbenchActions>;
}) {
  return (
    <>
      {data.toolsRunning ? (
        <div className="btnrow">
          <span className="note2">Training tools: {data.toolsText || "downloading"}…</span>
          <button className="btn sm" onClick={() => act.libAsk?.("levels", { do: "toolsCancel" })}>
            Cancel
          </button>
        </div>
      ) : data.toolsError && !data.toolsCancelled && !String(fs.text || "").includes(data.toolsError) ? (
        <span className="note2">{data.toolsError}</span>
      ) : null}
    </>
  );
}

function VersionMakers({
  row,
  fs,
  data,
  openDialog,
}: {
  row: LibraryCaptureRow;
  fs: LibraryFloorStatus;
  data: LibraryVersionsData;
  openDialog: (dialog: LibraryDialogState) => void;
}) {
  return (
    <div className="btnrow">
      {fs.can_optimize && row.canTrain !== false ? (
        <button
          className="btn sm"
          disabled={data.busy || data.optimizeRunning || data.lightRunning || data.toolsBusy}
          onClick={() => openDialog({ kind: "lighter", row })}
        >
          ＋ Make a lighter version…
        </button>
      ) : null}
      {fs.can_train && row.canTrain !== false ? (
        <button
          className="btn sm"
          disabled={data.busy || data.lightRunning || data.optimizeRunning}
          title="The older trainer: pick how many layers (23, 20, 16, 14) and how long it trains"
          onClick={() => openDialog({ kind: "layers", row })}
        >
          Choose layers…
        </button>
      ) : null}
    </div>
  );
}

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
