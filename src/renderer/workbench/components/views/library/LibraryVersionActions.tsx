// The library detail's Versions action buttons: Hear, Put on block, Remove from the Floor and Delete.

import type { WorkbenchActions } from "../../../WorkbenchFacade";
import type {
  LibraryCaptureRow,
  LibraryVersion,
  LibraryVersionInfo,
  LibraryVersionPlace,
  LibraryVersionsData,
} from "./libraryTypes";
import type { AskVersion, VersionContext, VersionFacts } from "./libraryVersionTypes";

/** Implements the `HearAction` helper in the library version actions module. */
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
  const title = active
    ? "Stop playing"
    : "Play your " +
      source +
      " recording through the " +
      (versionKey === "original" ? "original" : info.name + " version") +
      " on this PC, not the Floor.";
  return (
    <button
      className="btn sm"
      disabled={busy && !active}
      onClick={() => (active ? act.libAsk?.("levels", { do: "listenStop" }) : ask2("listen", versionKey))}
      title={title}
    >
      {active ? "■ Stop" : "▶ Hear"}
    </button>
  );
}

/** Implements the `UseAction` helper in the library version actions module. */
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

/** Removes the message. */
function removeMessage(
  row: LibraryCaptureRow,
  place: LibraryVersionPlace,
  versionKey: string,
  info: LibraryVersionInfo,
): string {
  const name = versionKey === "original" ? "the original" : "the " + info.name + " version";
  const slotWords = (place.slots.length === 1 ? "slot " : "slots ") + place.slots.join(", ");
  return (
    "Remove " +
    name +
    " of “" +
    row.name +
    "” from the Floor? " +
    slotWords.charAt(0).toUpperCase() +
    slotWords.slice(1) +
    (place.slots.length === 1 ? " is" : " are") +
    " emptied. No preset opened in this editor uses it; presets not opened here are not known. It stays on this PC, so you can put it back."
  );
}

/** Implements the `RemoveAction` helper in the library version actions module. */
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
  const label = data.demo ? "Remove from demo" : "Remove from Floor";
  return (
    <button
      className="btn sm"
      disabled={busy}
      onClick={async () => {
        if (await data.confirm(removeMessage(row, place, versionKey, info), label)) ask2("floorRemove", versionKey);
      }}
    >
      {label}
    </button>
  );
}

/** Implements the `DeleteAction` helper in the library version actions module. */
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

/** Implements the `OnBlockNote` helper in the library version actions module. */
function OnBlockNote() {
  return (
    <span
      className="note2"
      style={{ color: "#7fd48a", fontWeight: 600, alignSelf: "center" }}
      title="The selected block plays this version now."
    >
      ● On the block
    </span>
  );
}

/** Implements the `VersionUseOrNote` helper in the library version actions module. */
function VersionUseOrNote({
  version,
  facts,
  ctx,
  ask2,
}: {
  version: LibraryVersion;
  facts: VersionFacts;
  ctx: VersionContext;
  ask2: AskVersion;
}) {
  const { connected, onBlock } = ctx;
  if (connected && onBlock === version.key) return <OnBlockNote />;
  if (!facts.showUse) return null;
  return (
    <UseAction canInstall={ctx.fs.can_install} busy={ctx.busy} versionKey={version.key} info={facts.info} ask2={ask2} />
  );
}

/** Implements the `VersionPrimaryActions` helper in the library version actions module. */
function VersionPrimaryActions({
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
  const { active, showHear } = facts;
  const { busy, source } = ctx;
  return (
    <>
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
      <VersionUseOrNote version={version} facts={facts} ctx={ctx} ask2={ask2} />
    </>
  );
}

/** Implements the `VersionSecondaryActions` helper in the library version actions module. */
function VersionSecondaryActions({
  version,
  facts,
  ctx,
  ask2,
}: {
  version: LibraryVersion;
  facts: VersionFacts;
  ctx: VersionContext;
  ask2: AskVersion;
}) {
  const { place } = facts;
  const { row, data, connected, busy } = ctx;
  return (
    <>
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
    </>
  );
}

/** Implements the `VersionActions` helper in the library version actions module. */
export default function VersionActions({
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
  const { showHear, showUse, place } = facts;
  const { connected, onBlock } = ctx;
  const onBlockHere = connected && onBlock === version.key;
  const hasActions =
    showHear || onBlockHere || showUse || (connected && place.removable) || (connected && version.key !== "original");
  if (!hasActions) return null;
  return (
    <div className="btnrow" style={{ gridColumn: "2 / -1", gap: 6 }}>
      <VersionPrimaryActions version={version} facts={facts} ctx={ctx} act={act} ask2={ask2} />
      <VersionSecondaryActions version={version} facts={facts} ctx={ctx} ask2={ask2} />
    </div>
  );
}
