// Opt-in timing trace for live control edits; disabled traces do no work and never affect ordering.

export type LiveTraceStage = "input" | "write" | "notification" | "push" | "applied";

export interface LiveSyncTrace {
  readonly enabled: boolean;
  mark(stage: LiveTraceStage, detail: string): void;
}

/** Makes a trace sink only when the caller explicitly enabled it. */
export function createLiveSyncTrace(enabled: boolean, sink: (line: string) => void): LiveSyncTrace {
  if (!enabled) return { enabled: false, mark: () => undefined };
  return {
    enabled: true,
    /** Writes one timestamped stage line to the configured diagnostic sink. */
    mark: (stage, detail) => sink(`HX_UNBOUND_LIVE_TRACE ${Date.now()} ${stage} ${detail}`),
  };
}

/** Logs the renderer application of a state that carries the opt-in trace flag. */
export function traceAppliedState(state: unknown): void {
  if (!state || typeof state !== "object") return;
  const value = state as { liveTrace?: unknown; epoch?: unknown; revision?: unknown };
  if (value.liveTrace !== true) return;
  console.debug(
    `HX_UNBOUND_LIVE_TRACE ${Date.now()} applied epoch=${String(value.epoch ?? "")} revision=${String(
      value.revision ?? "",
    )}`,
  );
}
