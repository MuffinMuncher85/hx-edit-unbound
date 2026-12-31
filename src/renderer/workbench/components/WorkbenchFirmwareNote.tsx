// Banner that explains missing firmware or catalog prerequisites and allows the user to dismiss it.

import { useWorkbenchRuntime, useWorkbenchStore } from "../WorkbenchContext";
import { workbenchFirmwareNote } from "../../../domain/workbench/index";
import { useState, useSyncExternalStore } from "react";
import { captureMigrationViewStore } from "../services/CaptureMigrationService";
import CaptureMigrationDialog from "./views/library/CaptureMigrationDialog";

/** Shows the migration notice and, when opened, the review dialog for Main's latest job. */
function MigrationReview() {
  const { ask } = useWorkbenchRuntime();
  const [open, setOpen] = useState(false);
  const migration = useSyncExternalStore(
    captureMigrationViewStore.subscribe,
    captureMigrationViewStore.getSnapshot,
    captureMigrationViewStore.getSnapshot,
  ).job;
  if (!migration) return null;
  return (
    <>
      <div className="fwnote" role="status">
        <span>Capture migration review is ready.</span>
        <button className="btn sm" onClick={() => setOpen(true)}>
          Review
        </button>
      </div>
      {open ? (
        <CaptureMigrationDialog
          job={migration}
          onMove={() => ask("captureMigration", { do: "move", jobId: migration.id })}
          onStop={() => ask("captureMigration", { do: "stop", jobId: migration.id })}
          onResume={() => ask("captureMigration", { do: "resume", jobId: migration.id })}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

/** Implements the `WorkbenchFirmwareNote` helper in the workbench firmware note module. */
export default function WorkbenchFirmwareNote() {
  const { store } = useWorkbenchRuntime();
  const options = useWorkbenchStore((state) => state.server.options);
  const dismissed = useWorkbenchStore((state) => state.firmwareDismissed);
  const text = workbenchFirmwareNote(options, dismissed);
  return (
    <>
      <div className="fwnote" id="fwnote" role="status" hidden={!text}>
        <span>{text}</span>
        <button
          className="btn sm"
          id="fwnoteOk"
          onClick={() => store.getState().dismissFirmware(String((options && options.firmwareNotice) || ""))}
        >
          OK
        </button>
      </div>
      <MigrationReview />
    </>
  );
}
