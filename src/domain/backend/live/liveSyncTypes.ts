// Shared strict shapes for live control ordering: targets, queued values, gestures and unit changes.

import type { UsbMap } from "../usb/types";

export type ControlValue = boolean | number;

export interface LiveScheduler {
  /** Runs a callback on a later turn; returns a function that cancels it if it has not run. */
  schedule(callback: () => void): () => void;
}

export interface ControlTarget {
  dsp: number;
  id: string;
  key: string;
  kind: "param" | "bypass";
  paramIndex?: number;
  wireBlock: number;
}

export interface ControlChange {
  target: ControlTarget;
  value: ControlValue;
  phase: "begin" | "move" | "end" | "single";
}

export interface QueuedControlValue {
  value: ControlValue;
  seq: number;
}

export interface SentControlValue extends QueuedControlValue {
  sentAtMs: number;
}

export interface PendingControlWrite {
  target: ControlTarget;
  desired: QueuedControlValue | null;
  inFlight: SentControlValue | null;
  outstanding: SentControlValue[];
  confirmed: { value: ControlValue; atMs: number } | null;
  lastSentAtMs: number | null;
  failure: { text: string; atMs: number } | null;
}

export interface Gesture {
  gestureId: string;
  target: ControlTarget;
  beforeBlob: Uint8Array | null;
  changed: boolean;
  saved: boolean;
  startedAtMs: number;
}

export interface UnitNotice {
  eventId: number;
  payload: UsbMap | null;
  receivedAtMs: number;
  rawBytes?: Uint8Array | null;
}

export type UnitChange =
  | { kind: "value"; slot: number; index: number; value: ControlValue }
  | { kind: "bypass"; slot: number; value: boolean }
  | { kind: "presetLoaded" }
  | { kind: "completion"; requestSeq?: number }
  | { kind: "unknown"; eventId: number };

export interface ControlSyncState {
  epoch: string;
  revision: number;
  pending: Map<string, PendingControlWrite>;
  gestures: Map<string, Gesture>;
  health: "events" | "degraded" | "poll";
  reconcile: { needed: boolean; lastAtMs: number | null; reason: string | null };
  unsupportedEvents: Set<number>;
}
