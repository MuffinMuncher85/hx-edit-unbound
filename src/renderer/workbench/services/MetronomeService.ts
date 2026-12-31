// Renderer metronome service and external-store view. Reads and changes carry the visible preset epoch/revision;
// a state published for another context is never shown as this preset's values.

import type { ServerMessage } from "../../../shared/protocol/messages";
import type { MetronomeOutcome, MetronomeState } from "../../../shared/types/metronome";
import type { PresetState } from "../../../shared/types/preset";
import type { FirmwareAskBridge } from "./CaptureStoreService";
import { takeFirmwareRequestId } from "./FirmwareRequestIds";

export interface MetronomeContext {
  presetId: string;
  loadContext: string;
}

export interface MetronomeViewSnapshot {
  state: MetronomeState | null;
  outcome: MetronomeOutcome | null;
  pending: boolean;
}

/** Derives the context every metronome read/change for the loaded preset must carry. */
export function metronomeContextOf(state: PresetState | null): MetronomeContext | null {
  if (!state?.preset) return null;
  return {
    presetId: `${state.preset.setlist}:${state.preset.number}`,
    loadContext: `${state.epoch ?? "live"}:${state.revision ?? 0}`,
  };
}

/** Holds context-bound metronome messages for React's external-store hook. */
export class MetronomeView {
  private snapshot: MetronomeViewSnapshot = { state: null, outcome: null, pending: false };
  private readonly listeners = new Set<() => void>();

  /** Subscribes a component to this view's changes. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Returns the stable current snapshot. */
  readonly getSnapshot = (): MetronomeViewSnapshot => this.snapshot;

  /** Marks a read or change in flight without presenting a made-up value. */
  begin(): void {
    this.set({ ...this.snapshot, pending: true });
  }

  /** Consumes the two metronome message types; other messages belong elsewhere. */
  receive(message: ServerMessage): boolean {
    if (message.type === "metronome") {
      this.set({ ...this.snapshot, state: message.state, pending: false });
      return true;
    }
    if (message.type === "metronomeChange") {
      this.set({
        state: message.outcome.state ?? this.snapshot.state,
        outcome: message.outcome,
        pending: false,
      });
      return true;
    }
    return false;
  }

  /** Replaces the snapshot and notifies subscribers. */
  private set(snapshot: MetronomeViewSnapshot): void {
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener();
  }
}

export const metronomeView = new MetronomeView();

/** Sends context-bound metronome asks over the existing typed firmware bridge. */
export class MetronomeService {
  constructor(
    private readonly bridge: FirmwareAskBridge,
    private readonly view = metronomeView,
  ) {}

  /** Reads the metronome for this exact preset/load context; reading never writes the preset. */
  load(context: MetronomeContext): void {
    this.view.begin();
    this.send("read", context);
  }

  /** Changes beats/accent with the currently shown value as the compare-before-write anchor. */
  change(context: MetronomeContext, beats: number, accent: boolean): void {
    const shown = this.view.getSnapshot().state;
    const expectedValue = shown?.beats != null && shown.accent != null ? `${shown.beats}:${shown.accent}` : undefined;
    this.view.begin();
    this.send("change", context, {
      beats,
      accent,
      ...(expectedValue === undefined ? {} : { expectedValue }),
    });
  }

  /** Adds the mandatory context and a fresh request id to one firmware ask. */
  private send(action: "read" | "change", context: MetronomeContext, extra: Record<string, unknown> = {}): void {
    this.bridge.ask("firmware", {
      id: takeFirmwareRequestId(),
      method: "metronome",
      params: { action, ...context, ...extra },
    });
  }
}
