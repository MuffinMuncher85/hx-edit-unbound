// Workbench tuner overlay that manages input selection, pitch readings, and close actions.

import { traceRender } from "../../shared/dev/renderTrace";
import { useWorkbenchRuntime, useWorkbenchStore } from "../WorkbenchContext";
import { useTunerAudio } from "../hooks/useTunerAudio";

/** Implements the `Tuner` helper in the tuner module. */
export default function Tuner() {
  traceRender("Tuner");
  const open = useWorkbenchStore((state) => state.tunerOpen);
  const { store } = useWorkbenchRuntime();
  if (!open) return null;
  return <TunerPanel onClose={() => store.getState().setTunerOpen(false)} />;
}

/** Implements the `TunerPanel` helper in the tuner module. */
function TunerPanel({ onClose }: { onClose: () => void }) {
  const { device, inputs, reading, setDevice } = useTunerAudio(true);
  const cents = reading.cents as number | null;
  const color = cents === null ? "" : Math.abs(cents) <= 5 ? "#d7ed65" : Math.abs(cents) <= 15 ? "#f0c94a" : "";
  const left = 50 + Math.max(-50, Math.min(50, cents || 0));
  return (
    <div className="tnr" role="dialog" aria-label="Tuner">
      <div className="tnr-head">
        <span>Tuner</span>
        <button type="button" aria-label="Close the tuner" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="tnr-main">
        <div className="tnr-note" style={{ color }}>
          {reading.note}
        </div>
        <div className="tnr-read">{reading.detail}</div>
      </div>
      <div className="tnr-bar">
        <i style={{ left: left + "%" }} />
      </div>
      <div className="tnr-scale">
        <span>-50</span>
        <span>0</span>
        <span>+50</span>
      </div>
      <select aria-label="Audio input" value={device} onChange={(event) => setDevice(event.target.value)}>
        {inputs.length ? (
          inputs.map((input: { id: string; label: string }) => (
            <option key={input.id} value={input.id}>
              {input.label}
            </option>
          ))
        ) : (
          <option value="">Audio input</option>
        )}
      </select>
    </div>
  );
}
