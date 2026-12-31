// The library detail's Versions panel tools and makers rows.

import type { WorkbenchActions } from "../../../WorkbenchFacade";
import type { LibraryCaptureRow, LibraryDialogState, LibraryFloorStatus, LibraryVersionsData } from "./libraryTypes";

/** Implements the `VersionTools` helper in the library version panels module. */
export function VersionTools({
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

/** Implements the `VersionMakers` helper in the library version panels module. */
export function VersionMakers({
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
