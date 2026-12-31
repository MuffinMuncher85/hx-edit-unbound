// Guarded Main metronome adapter. Every read or write belongs to an explicit preset and load context; a late reply
// from an older load is discarded, and only a fresh matching read after the write confirms the new values.

import {
  acceptMetronomeRead,
  confirmMetronomeChange,
  sameMetronomeContext,
  type MetronomeContext,
} from "../../../domain/backend/firmware/metronomeState";
import type { MetronomeWorkerParams } from "../../../domain/backend/firmware/workerProtocol";
import type { MetronomeOutcome, MetronomeState } from "../../../shared/types/metronome";

export interface FloorMetronomeReading {
  source: "preset" | "global";
  beats: number;
  accent: boolean;
}

export type FloorMetronomeRead = FloorMetronomeReading | "transition" | "unsupported";
export type FloorMetronomeWrite = "confirmed" | "refused" | "transition" | "unknown";

/** The narrow device surface the worker needs; the live adapter checks the Floor's load count on every call. */
export interface FloorMetronomePort {
  context(): MetronomeContext | null;
  read(context: MetronomeContext): Promise<FloorMetronomeRead>;
  write(context: MetronomeContext, beats: number, accent: boolean): Promise<FloorMetronomeWrite>;
}

/** The context a request names, or null when either half is absent. */
function requestContext(params: MetronomeWorkerParams): MetronomeContext {
  return { presetId: params.presetId, loadContext: params.loadContext };
}

/** Whether the live preset and load still equal the context this operation was sent for. */
function stillCurrent(port: FloorMetronomePort, context: MetronomeContext): boolean {
  const now = port.context();
  return now !== null && now.presetId === context.presetId && now.loadContext === context.loadContext;
}

/** A blank state used only before the Floor has returned a fresh reading for this context. */
function readingState(context: MetronomeContext): MetronomeState {
  return { ...context, source: "preset", beats: null, accent: null, status: "reading" };
}

/** Refuses an operation whose own context is already older than the live preset. */
function staleRequest(port: FloorMetronomePort, context: MetronomeContext): boolean {
  return !stillCurrent(port, context);
}

/** Runs context-guarded reads and read-change-read writes for one Floor connection. */
export class FloorMetronomeWorker {
  constructor(private readonly port: FloorMetronomePort) {}

  /** Reads only for the named context and drops a reply if the preset or load changed while it was in flight. */
  async read(params: MetronomeWorkerParams): Promise<MetronomeOutcome> {
    const context = requestContext(params);
    if (staleRequest(this.port, context))
      return { result: "cancelled", reason: "The preset changed before its metronome could be read." };
    const reading = await this.port.read(context);
    if (!stillCurrent(this.port, context))
      return { result: "cancelled", reason: "The preset changed while its metronome was being read." };
    if (reading === "transition")
      return { result: "cancelled", state: readingState(context), reason: "The preset is still loading." };
    const state = this.stateFromReading(context, reading);
    return { result: "confirmed", state };
  }

  /** Applies beats/accent only after rechecking context and the value the player saw, then read-back confirms it. */
  async change(params: MetronomeWorkerParams, previous: MetronomeState | null): Promise<MetronomeOutcome> {
    const context = requestContext(params);
    const seen = previous && sameMetronomeContext(previous, context) ? previous : null;
    if (staleRequest(this.port, context))
      return { result: "cancelled", reason: "The preset changed before its metronome could be changed." };
    if (params.beats === undefined || params.accent === undefined)
      return { result: "refused", state: seen ?? undefined, reason: "Both beats and accent are needed." };
    const fresh = await this.read(params);
    if (fresh.result !== "confirmed" || !fresh.state) return fresh;
    const shown = fresh.state;
    const checked = this.checkChange(params, shown);
    if (checked) return checked;
    if (staleRequest(this.port, context))
      return { result: "cancelled", state: shown, reason: "The preset changed just before the write." };
    const written = await this.port.write(context, params.beats, params.accent);
    return this.afterWrite(params, shown, written);
  }

  /** Converts a successful fresh device read into the guarded state the page receives. */
  private stateFromReading(context: MetronomeContext, reading: FloorMetronomeReading | "unsupported"): MetronomeState {
    if (reading === "unsupported") {
      return {
        ...context,
        source: "unsupported",
        beats: null,
        accent: null,
        status: "unavailable",
      };
    }
    return acceptMetronomeRead(readingState(context), context, {
      source: reading.source,
      beats: reading.beats,
      accent: reading.accent,
    });
  }

  /** Returns a refusal/unchanged outcome before any write, or null when the player's chosen value may be written. */
  private checkChange(params: MetronomeWorkerParams, shown: MetronomeState): MetronomeOutcome | null {
    if (shown.source === "unsupported" || shown.status === "unavailable")
      return { result: "refused", state: shown, reason: "This Floor does not report preset metronome values." };
    if (shown.source === "global")
      return { result: "refused", state: shown, reason: "Per Preset is off; turn it on in Floor settings first." };
    if (shown.beats === null || shown.accent === null)
      return { result: "cancelled", state: shown, reason: "The preset's metronome is not known yet." };
    if (params.expectedValue !== undefined && params.expectedValue !== `${shown.beats}:${shown.accent}`)
      return { result: "refused", state: shown, reason: "The metronome value changed since it was shown." };
    if (shown.beats === params.beats && shown.accent === params.accent)
      return { result: "unchanged", state: shown, reason: "The metronome already has those values." };
    return null;
  }

  /** Reads back after the write and never reports success from the write reply alone. */
  private async afterWrite(
    params: MetronomeWorkerParams,
    shown: MetronomeState,
    written: FloorMetronomeWrite,
  ): Promise<MetronomeOutcome> {
    const context = requestContext(params);
    if (!stillCurrent(this.port, context))
      return { result: "cancelled", state: shown, reason: "The preset changed while the metronome was being changed." };
    if (written === "unknown")
      return { result: "unknown", state: shown, reason: "The write may have reached the Floor; read again." };
    if (written === "transition" || written === "refused")
      return {
        result: written === "transition" ? "cancelled" : "refused",
        state: shown,
        reason: "The Floor refused the metronome change.",
      };
    const read = await this.port.read(context);
    if (!stillCurrent(this.port, context))
      return { result: "cancelled", state: shown, reason: "The preset changed after the write." };
    if (read === "transition" || read === "unsupported" || read.source !== "preset")
      return { result: "unknown", state: shown, reason: "The metronome could not be read back as a preset value." };
    if (read.beats !== params.beats || read.accent !== params.accent)
      return { result: "refused", state: shown, reason: "The Floor kept its previous metronome values." };
    return {
      result: "confirmed",
      state: confirmMetronomeChange(shown, context, read.beats, read.accent),
    };
  }
}
