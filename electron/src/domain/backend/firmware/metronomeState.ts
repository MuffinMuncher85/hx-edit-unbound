// Context guard for the preset metronome. A late reply or pending change from another load cannot be applied.

import type { MetronomeState } from "../../../shared/types/metronome";

export interface MetronomeContext {
  presetId: string;
  loadContext: string;
}

/** Whether a reading or pending change still belongs to the loaded preset. */
export function sameMetronomeContext(state: MetronomeState, context: MetronomeContext): boolean {
  return state.presetId === context.presetId && state.loadContext === context.loadContext;
}

/** Applies a fresh read only within its own context; an unsupported read hides the preset tile. */
export function acceptMetronomeRead(
  state: MetronomeState,
  context: MetronomeContext,
  read: Pick<MetronomeState, "source" | "beats" | "accent">,
): MetronomeState {
  if (!sameMetronomeContext(state, context))
    return {
      ...state,
      ...read,
      loadContext: context.loadContext,
      status: read.source === "unsupported" ? "unavailable" : "fresh",
      pendingChange: undefined,
    };
  return {
    ...state,
    ...read,
    status: read.source === "unsupported" ? "unavailable" : "fresh",
    pendingChange: undefined,
  };
}

/** Starts a pending change for the same context without pretending the Floor accepted it yet. */
export function requestMetronomeChange(
  state: MetronomeState,
  context: MetronomeContext,
  beats: number,
  accent: boolean,
): MetronomeState | null {
  if (!sameMetronomeContext(state, context) || state.source !== "preset" || beats < 2 || beats > 12) return null;
  return { ...state, pendingChange: { beats, accent } };
}

/** Converts a read-back confirmation into the preset's unsaved value, or ignores a stale response. */
export function confirmMetronomeChange(
  state: MetronomeState,
  context: MetronomeContext,
  beats: number,
  accent: boolean,
): MetronomeState {
  if (!sameMetronomeContext(state, context)) return state;
  return { ...state, beats, accent, status: "unsaved", pendingChange: undefined };
}

/** The tile is offered only when this connection has a readable per-preset value. */
export function metronomeTileVisible(state: MetronomeState): boolean {
  return (
    state.source !== "unsupported" && state.status !== "unavailable" && state.beats !== null && state.accent !== null
  );
}
