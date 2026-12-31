// Reviewed settings backup and post-install recovery dialog. Rows are ticked explicitly; skipped entries keep their
// reasons, and no Floor write is requested until the restore/put-back button is pressed.

import { createPortal } from "react-dom";
import type { RestorePlan, SettingsChangeResult } from "../../../../shared/types/floorSettings";
import type { FloorSettingsRecoverySnapshot } from "../../services/FloorSettingsRecoveryService";

const RESULT_WORD: Record<SettingsChangeResult, string> = {
  confirmed: "Changed",
  unchanged: "Already the same",
  refused: "Refused",
  unknown: "Not known",
};

interface RecoveryDialogProps {
  snapshot: FloorSettingsRecoverySnapshot;
  onToggle: (identifier: string) => void;
  onConfirm: () => void;
  onClose: () => void;
}

/** The checkbox rows eligible for the current review. */
function RecoveryRows({
  plan,
  snapshot,
  onToggle,
}: {
  plan: RestorePlan;
  snapshot: FloorSettingsRecoverySnapshot;
  onToggle: (identifier: string) => void;
}) {
  return (
    <div className="settings-groups">
      {plan.toWrite.map((entry) => (
        <label key={entry.identifier} className="settings-row">
          <span className="settings-name">
            <input
              type="checkbox"
              checked={snapshot.selected.includes(entry.identifier)}
              disabled={snapshot.mode === "done"}
              onChange={() => onToggle(entry.identifier)}
            />
            <span>{entry.identifier}</span>
          </span>
          <span>{String(entry.value)}</span>
        </label>
      ))}
    </div>
  );
}

/** Lists skipped entries and the outcome words of an applied review. */
function RecoveryNotes({ snapshot, plan }: { snapshot: FloorSettingsRecoverySnapshot; plan: RestorePlan }) {
  return (
    <>
      {plan.skip.length ? (
        <p className="settings-note">
          Not restored: {plan.skip.map((item) => item.identifier + " (" + item.reason + ")").join(", ")}
        </p>
      ) : null}
      {snapshot.results.length ? (
        <p className="settings-note">
          {snapshot.results.map((item) => item.identifier + ": " + RESULT_WORD[item.status]).join(" · ")}
        </p>
      ) : null}
    </>
  );
}

/** The dialog's action row; the close word changes for a reset question and after completion. */
function RecoveryActions({
  snapshot,
  count,
  onConfirm,
  onClose,
}: {
  snapshot: FloorSettingsRecoverySnapshot;
  count: number;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const reset = snapshot.mode === "reset";
  return (
    <div className="btnrow">
      <button className="btn" onClick={onClose}>
        {snapshot.mode === "done" ? "Done" : reset ? "Leave them" : "Close"}
      </button>
      <span className="sp" />
      {snapshot.mode !== "done" ? (
        <button className="btn pri" disabled={count === 0} onClick={onConfirm}>
          {reset ? "Put back " : "Restore "}
          {count}
        </button>
      ) : null}
    </div>
  );
}

/** Renders the review: ticked eligible writes, skipped reasons and the confirmed action. */
export default function FloorSettingsRecoveryDialog({ snapshot, onToggle, onConfirm, onClose }: RecoveryDialogProps) {
  const plan = snapshot.plan;
  if (!plan) return null;
  const reset = snapshot.mode === "reset";
  return createPortal(
    <div className="modal settings-recovery-modal" role="dialog" aria-modal="true" aria-label="Settings recovery">
      <div className="guard settings-guard">
        <h4>{reset ? "Put your settings back?" : "Restore settings from backup"}</h4>
        <p className="settings-note">
          {reset
            ? "Your Floor's settings are at their defaults, as after a firmware install. Tick only the rows to put back."
            : "Review the backup against the current reading. Only supported, valid rows can be restored."}
        </p>
        <RecoveryRows plan={plan} snapshot={snapshot} onToggle={onToggle} />
        <RecoveryNotes snapshot={snapshot} plan={plan} />
        <RecoveryActions snapshot={snapshot} count={snapshot.selected.length} onConfirm={onConfirm} onClose={onClose} />
      </div>
    </div>,
    document.body,
  );
}
