// Shared version-change notice: names every blocker, shows the corrective action, warns about Snapshot Edits
// Discard and reports whether the read-back result exposes put-back data.

import { useSyncExternalStore } from "react";
import { captureVersionView, versionBlockerWords, versionDiscardWarning } from "../services/CaptureVersionService";

/** States whether the starting snapshot was recalled and whether put-back data exists. */
function VersionResultNote({
  result,
}: {
  result: NonNullable<ReturnType<typeof captureVersionView.getSnapshot>["result"]>;
}) {
  return (
    <p>
      {result.restored ? "The starting snapshot was recalled. " : "The starting snapshot could not be recalled. "}
      {result.canPutBack ? "Put-back data is available; this is not one undo entry." : ""}
    </p>
  );
}

/** Renders the latest version plan/result whenever the version-change coordinator publishes one. */
export default function VersionChangeNotice() {
  const snapshot = useSyncExternalStore(
    captureVersionView.subscribe,
    captureVersionView.getSnapshot,
    captureVersionView.getSnapshot,
  );
  const plan = snapshot.plan;
  if (!plan) return null;
  const discard = versionDiscardWarning(plan);
  return (
    <div className="version-notice" role="status">
      <h5>
        Version change · {plan.currentVersion} → {plan.targetVersion}
      </h5>
      {plan.blockers.length ? (
        <ul>
          {plan.blockers.map((blocker, index) => (
            <li key={index}>{versionBlockerWords(blocker)}</li>
          ))}
        </ul>
      ) : (
        <p>The plan allows this version change.</p>
      )}
      {discard ? <p className="warn">{discard}</p> : null}
      {plan.proposedFix ? <p>{plan.proposedFix}</p> : null}
      {snapshot.result ? <VersionResultNote result={snapshot.result} /> : null}
    </div>
  );
}
