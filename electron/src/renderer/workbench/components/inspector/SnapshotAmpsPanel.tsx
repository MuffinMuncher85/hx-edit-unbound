// Amp-per-snapshot controls inside Snapshot values. The panel lists Floor/version captures as amp choices and sends
// task-shaped snapshot-amp plans; it is absent for Full and non-NAM blocks.

import { useState } from "react";
import type { Block } from "../../../../shared/types/preset";
import type { InspectorAsk, InspectorParam, InspectorState } from "../../models";
import { SnapshotAmpService, snapshotAmpView, type SnapshotAmpView } from "../../services/SnapshotAmpService";

/** Returns the three explicitly labelled action buttons for one chosen amp number. */
function ampActionSpecs(view: SnapshotAmpView, block: Block, service: SnapshotAmpService, amp: number) {
  return [
    [
      "Set this snapshot",
      "Change only the snapshot that is on now",
      () => service.setOne(view, block, String(view.current), amp),
    ],
    [
      "Use in all snapshots",
      "Use this amp in every snapshot. Each snapshot write is separate.",
      () => service.copyAll(view, block, amp),
    ],
    [
      "Turn off…",
      "Turn Amp per snapshot off and keep this amp in the snapshots that differ",
      () => service.turnOff(view, block, amp),
    ],
  ] as const;
}

/** Renders the amp choice and the single/all/off buttons for one available block. */
function AmpActions({
  view,
  block,
  service,
  picked,
  onPick,
}: {
  view: SnapshotAmpView;
  block: Block;
  service: SnapshotAmpService;
  picked: number;
  onPick: (slot: number) => void;
}) {
  const amp = picked || view.choices[0]?.slot || view.rows[view.current]?.ampNumber || 1;
  return (
    <div className="btnrow">
      <select className="lvpick" value={amp} onChange={(event) => onPick(Number(event.target.value))}>
        {view.choices.map((choice) => (
          <option key={choice.slot} value={choice.slot}>
            Model {choice.slot} · {choice.name}
          </option>
        ))}
      </select>
      {ampActionSpecs(view, block, service, amp).map(([label, title, run]) => (
        <button key={label} className="btn" title={title} onClick={run}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** Renders the compatible amp rows and the explicit single/all/off actions. */
export default function SnapshotAmpsPanel({
  block,
  params,
  state,
  ask,
}: {
  block: Block | null;
  params: InspectorParam[];
  state: InspectorState | null;
  ask: InspectorAsk;
}) {
  const view = snapshotAmpView(block, params, state);
  const [picked, setPicked] = useState(0);
  if (!block || !state || !view) return null;
  const service = new SnapshotAmpService(ask, state);
  return (
    <section className="snapamps" style={{ marginBottom: 12 }}>
      <h5>Amp per snapshot</h5>
      <p className="tabnote">{view.rows.map((row) => `${row.name}: ${row.ampNumber ?? "—"}`).join(" · ")}</p>
      <AmpActions view={view} block={block} service={service} picked={picked} onPick={setPicked} />
    </section>
  );
}
