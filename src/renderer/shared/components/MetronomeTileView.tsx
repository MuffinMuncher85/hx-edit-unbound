// Shared metronome tile and its beats/accent controls. It only shows a state whose preset/load context is still the
// visible one, and global or unsupported values are never made writable here.

import { useEffect, useState } from "react";
import { metronomeTileVisible, sameMetronomeContext } from "../../../domain/backend/firmware/metronomeState";
import type { MetronomeState } from "../../../shared/types/metronome";
import type { MetronomeContext, MetronomeViewSnapshot } from "../../workbench/services/MetronomeService";

interface MetronomeTileProps {
  snapshot: MetronomeViewSnapshot;
  context: MetronomeContext | null;
  onLoad: () => void;
  onChange: (beats: number, accent: boolean) => void;
}

/** The beats picker for a preset-owned metronome. */
function BeatsControl({
  state,
  editable,
  onChange,
}: {
  state: MetronomeState;
  editable: boolean;
  onChange: (beats: number, accent: boolean) => void;
}) {
  return (
    <label>
      Beats
      <select
        value={state.beats ?? 4}
        disabled={!editable}
        onChange={(event) => onChange(Number(event.target.value), state.accent ?? false)}
      >
        {Array.from({ length: 11 }, (_, index) => index + 2).map((beats) => (
          <option key={beats} value={beats}>
            {beats}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The accent switch for a preset-owned metronome. */
function AccentControl({
  state,
  editable,
  onChange,
}: {
  state: MetronomeState;
  editable: boolean;
  onChange: (beats: number, accent: boolean) => void;
}) {
  return (
    <label>
      <input
        type="checkbox"
        checked={state.accent ?? false}
        disabled={!editable}
        onChange={(event) => onChange(state.beats ?? 4, event.target.checked)}
      />
      Accent
    </label>
  );
}

/** The opened controls, warnings and save limitation of the metronome tile. */
function MetronomePanel({
  snapshot,
  state,
  editable,
  onChange,
}: {
  snapshot: MetronomeViewSnapshot;
  state: MetronomeState;
  editable: boolean;
  onChange: (beats: number, accent: boolean) => void;
}) {
  return (
    <div className="metro-panel" role="group" aria-label="Metronome values">
      <BeatsControl state={state} editable={editable} onChange={onChange} />
      <AccentControl state={state} editable={editable} onChange={onChange} />
      {state.source === "global" ? (
        <p>Per Preset is off; the global values are in force. Turn Per Preset on in Floor settings.</p>
      ) : null}
      {snapshot.outcome ? <p>{snapshot.outcome.reason ?? snapshot.outcome.result}</p> : null}
      <p>Undo does not restore these values; Save is still needed.</p>
    </div>
  );
}

/** Renders the effective beats/accent and, when preset-owned, the exactly intended change controls. */
export default function MetronomeTileView({ snapshot, context, onLoad, onChange }: MetronomeTileProps) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    onLoad();
  }, [context?.presetId, context?.loadContext, onLoad]);
  const state = snapshot.state;
  if (!context || !state || !sameMetronomeContext(state, context) || !metronomeTileVisible(state)) return null;
  const editable = state.source === "preset" && !snapshot.pending;
  return (
    <div className="metro">
      <button
        className="metro-tile"
        aria-expanded={open}
        title="The preset's metronome values"
        onClick={() => setOpen((value) => !value)}
      >
        <b>{state.beats}</b> beats
        <span>{state.accent ? "Accent on" : "Accent off"}</span>
        <small>{state.source === "preset" ? "This preset" : "Global"}</small>
      </button>
      {open ? <MetronomePanel snapshot={snapshot} state={state} editable={editable} onChange={onChange} /> : null}
    </div>
  );
}
