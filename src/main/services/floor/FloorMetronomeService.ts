// Main metronome coordinator: keeps only the last context-bound state and publishes every fresh reading or
// read-change-read outcome through typed messages; it never exposes arbitrary device commands.

import type { MetronomeWorkerParams } from "../../../domain/backend/firmware/workerProtocol";
import type { ServerMessage } from "../../../shared/protocol/messages";
import type { MetronomeOutcome, MetronomeState } from "../../../shared/types/metronome";
import { FloorMetronomeWorker, type FloorMetronomePort } from "./FloorMetronomeWorker";

/** Holds the context-bound metronome state and emits one message per completed read or change. */
export class FloorMetronomeService {
  private readonly worker: FloorMetronomeWorker;
  private state: MetronomeState | null = null;

  constructor(
    port: FloorMetronomePort,
    private readonly emit: (message: ServerMessage) => void = () => undefined,
  ) {
    this.worker = new FloorMetronomeWorker(port);
  }

  /** Returns the last accepted state only for the context that asked for it. */
  currentState(presetId: string, loadContext: string): MetronomeState | null {
    const state = this.state;
    if (!state || state.presetId !== presetId || state.loadContext !== loadContext) return null;
    return state;
  }

  /** Re-reads the metronome for this context and publishes only an accepted fresh state. */
  async refresh(params: MetronomeWorkerParams): Promise<MetronomeOutcome> {
    const outcome = await this.worker.read(params);
    const accepted = this.accept(params, outcome);
    if (accepted) {
      this.state = accepted;
      this.emit({ type: "metronome", state: accepted });
    }
    return outcome;
  }

  /** Performs one guarded change, publishes its outcome and accepts its state only in the same context. */
  async change(params: MetronomeWorkerParams): Promise<MetronomeOutcome> {
    const previous = this.currentState(params.presetId, params.loadContext);
    const outcome = await this.worker.change(params, previous);
    const accepted = this.accept(params, outcome);
    if (accepted) {
      this.state = accepted;
      this.emit({ type: "metronome", state: accepted });
    }
    this.emit({ type: "metronomeChange", outcome });
    return outcome;
  }

  /** A late reply for another initial request context is never kept or published. */
  private accept(params: MetronomeWorkerParams, outcome: MetronomeOutcome): MetronomeState | null {
    const state = outcome.state;
    if (!state) return null;
    if (state.presetId !== params.presetId || state.loadContext !== params.loadContext) return null;
    return state;
  }
}
