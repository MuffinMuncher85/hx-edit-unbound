// Workbench top-bar metronome tile adapter: derives context from the loaded preset and bridges the shared tile.

import { useCallback, useMemo, useSyncExternalStore } from "react";
import MetronomeTileView from "../../../shared/components/MetronomeTileView";
import { useWorkbenchRuntime, useWorkbenchStore } from "../../WorkbenchContext";
import { MetronomeService, metronomeContextOf, metronomeView } from "../../services/MetronomeService";

/** Connects the shared tile to the Workbench preset state and its typed firmware ask bridge. */
export default function MetronomeTile() {
  const { ask } = useWorkbenchRuntime();
  const service = useMemo(() => new MetronomeService({ ask }), [ask]);
  const snapshot = useSyncExternalStore(metronomeView.subscribe, metronomeView.getSnapshot, metronomeView.getSnapshot);
  const state = useWorkbenchStore((value) => value.server.state);
  const context = useMemo(
    () => metronomeContextOf(state),
    [state?.preset?.setlist, state?.preset?.number, state?.epoch, state?.revision],
  );
  const load = useCallback(() => {
    if (context) service.load(context);
  }, [context, service]);
  const change = useCallback(
    (beats: number, accent: boolean) => {
      if (context) service.change(context, beats, accent);
    },
    [context, service],
  );
  return <MetronomeTileView snapshot={snapshot} context={context} onLoad={load} onChange={change} />;
}
