// Renderer settings service and external-store view. It sends only typed settings asks and changes its displayed
// reading when Main publishes a fresh connection-scoped reading or confirmed change outcome.

import type { ServerMessage } from "../../../shared/protocol/messages";
import type { SettingsChangeOutcome, SettingsReading, SettingsRow } from "../../../shared/types/floorSettings";
import type { FirmwareAskBridge } from "./CaptureStoreService";
import { takeFirmwareRequestId } from "./FirmwareRequestIds";

export interface FloorSettingsSnapshot {
  reading: SettingsReading | null;
  outcome: SettingsChangeOutcome | null;
  pending: "read" | "change" | null;
}

/** Holds the latest settings messages for React's external-store hook. */
export class FloorSettingsView {
  private snapshot: FloorSettingsSnapshot = { reading: null, outcome: null, pending: null };
  private readonly listeners = new Set<() => void>();

  /** Subscribes a settings component to state changes. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Returns the stable current snapshot. */
  readonly getSnapshot = (): FloorSettingsSnapshot => this.snapshot;

  /** Marks one request in flight without presenting it as a Floor value. */
  begin(action: "read" | "change"): void {
    this.set({ ...this.snapshot, pending: action });
  }

  /** Consumes Main's typed settings messages and reports whether they were settings messages. */
  receive(message: ServerMessage): boolean {
    if (message.type === "floorSettingsReading") {
      this.set({
        ...this.snapshot,
        reading: message.reading,
        pending: this.snapshot.pending === "read" ? null : this.snapshot.pending,
      });
      return true;
    }
    if (message.type === "floorSettingsChange") {
      this.set({
        reading: message.outcome.reading ?? this.snapshot.reading,
        outcome: message.outcome,
        pending: null,
      });
      return true;
    }
    return false;
  }

  /** Replaces the snapshot and notifies React subscribers. */
  private set(snapshot: FloorSettingsSnapshot): void {
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener();
  }
}

export const floorSettingsView = new FloorSettingsView();

/** Sends settings reads and single-row changes through the existing firmware ask bridge. */
export class FloorSettingsService {
  constructor(
    private readonly bridge: FirmwareAskBridge,
    private readonly view = floorSettingsView,
  ) {}

  /** Requests a fresh complete settings reading; opening the page never writes anything. */
  load(): void {
    this.view.begin("read");
    this.bridge.ask("firmware", {
      id: takeFirmwareRequestId(),
      method: "settings",
      params: { action: "read" },
    });
  }

  /** Requests a change to one row while carrying the exact value the player saw. */
  change(row: SettingsRow, value: unknown): void {
    if (row.permission === "read-only" || row.permission === "unknown" || row.permission === "future") return;
    if (row.permission === "missing" || row.permission === "invalid") return;
    this.view.begin("change");
    this.bridge.ask("firmware", {
      id: takeFirmwareRequestId(),
      method: "settings",
      params: { action: "change", settingId: row.identifier, value, expectedValue: row.rawValue },
    });
  }
}
