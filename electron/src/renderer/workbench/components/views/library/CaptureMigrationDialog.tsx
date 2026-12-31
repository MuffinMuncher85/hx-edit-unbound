// Migration review dialog: row numbers, blocked reasons, per-row states and the explicit Move/Stop/Resume actions.
// Nothing is sent until one of the action buttons is clicked.

import { createPortal } from "react-dom";
import type { CaptureMigrationView } from "../../../../../shared/types/floorCaptureIdentity";
import { migrationHasWork, migrationSummary } from "../../../services/CaptureMigrationService";

interface MigrationDialogProps {
  job: CaptureMigrationView;
  onMove: () => void;
  onStop: () => void;
  onResume: () => void;
  onClose: () => void;
}

/** The action row; while running it offers Stop, otherwise Resume or Move. */
function MigrationActions({ job, onMove, onStop, onResume, onClose }: MigrationDialogProps) {
  const canMove = !job.running && job.rows.some((row) => row.preflight === "planned" && row.state === "pending");
  const canResume = !job.running && job.canResume && migrationHasWork(job);
  return (
    <div className="btnrow">
      <button className="btn" onClick={onClose}>
        Close
      </button>
      <span className="sp" />
      {job.running ? (
        <button className="btn danger" onClick={onStop}>
          Stop
        </button>
      ) : canResume ? (
        <button className="btn pri" onClick={onResume}>
          Resume
        </button>
      ) : (
        <button className="btn pri" disabled={!canMove} onClick={onMove}>
          Move
        </button>
      )}
    </div>
  );
}

/** Lists one capture row and its current review state. */
function MigrationRowLine({ row }: { row: CaptureMigrationView["rows"][number] }) {
  return (
    <div className="settings-row">
      <span className="settings-name">
        <span>{row.captureId}</span>
        <small>
          {row.fromIrSlot !== undefined ? "slot " + row.fromIrSlot + " → " : ""}
          {row.toStoreNumber !== undefined ? "Model " + row.toStoreNumber : row.preflight}
        </small>
      </span>
      <span>
        {row.state} · {row.detail}
      </span>
    </div>
  );
}

/** Renders the reviewed job and its allowed actions without automatic conflict resolution. */
export default function CaptureMigrationDialog({ job, onMove, onStop, onResume, onClose }: MigrationDialogProps) {
  return createPortal(
    <div className="modal settings-migration-modal" role="dialog" aria-modal="true" aria-label="Capture migration">
      <div className="guard settings-guard">
        <h4>Move Lite captures to the store</h4>
        <p className="settings-note">{migrationSummary(job)}</p>
        <div className="settings-groups">
          {job.rows.map((row) => (
            <MigrationRowLine key={row.captureId + ":" + row.fromIrSlot} row={row} />
          ))}
        </div>
        <p className="settings-note">
          Blocked and conflicting rows are never moved automatically. Resolve them on the Floor, then review again.
        </p>
        <MigrationActions job={job} onMove={onMove} onStop={onStop} onResume={onResume} onClose={onClose} />
      </div>
    </div>,
    document.body,
  );
}
