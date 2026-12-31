// Focus Mode metronome tile adapter: keeps the same context guard and shared controls as the Workbench tile.

import { useCallback, useMemo, useSyncExternalStore } from "react";
import MetronomeTileView from "../../shared/components/MetronomeTileView";
import { useFocusRuntime, useFocusStore } from "../FocusContext";
import { focusMetronomeContext } from "../services/MetronomeService";
import { MetronomeService, metronomeView } from "../../workbench/services/MetronomeService";

/** Connects the shared metronome tile to Focus Mode's mirrored preset state. */
export default function MetronomeTile() {
  const { ask } = useFocusRuntime();
  const service = useMemo(() => new MetronomeService({ ask }), [ask]);
  const snapshot = useSyncExternalStore(metronomeView.subscribe, metronomeView.getSnapshot, metronomeView.getSnapshot);
  const state = useFocusStore((value) => value.state);
  const context = useMemo(
    () => focusMetronomeContext(state),
    [state?.preset?.setlist, state?.preset?.number, state?.epoch, state?.revision],
  );
  /** Reloads only for the context this render is showing. */
  const load = useCallback(() => {
    if (context) service.load(context);
  }, [context, service]);
  /** Sends a change with the currently visible beats/accent anchor. */
  const change = useCallback(
    (beats: number, accent: boolean) => {
      if (context) service.change(context, beats, accent);
    },
    [context, service],
  );
  return <MetronomeTileView snapshot={snapshot} context={context} onLoad={load} onChange={change} />;
}
