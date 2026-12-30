// Live control writes: coalesce per-control values, send them as the gesture happens and keep one undo
// snapshot per gesture without encoding the whole preset.

import { encode } from "../helix/helixBlob";
import type { SessionBlock } from "../session/types";
import type {
  ControlSyncState,
  ControlTarget,
  Gesture,
  LiveScheduler,
  PendingControlWrite,
  QueuedControlValue,
  UnitChange,
} from "./liveSyncTypes";
import type { LiveHost } from "./liveTypes";
import { controlTargetOf, resolveControl, unitControlLocation, type ResolvedControl } from "./liveUnitTargets";

interface HostSync {
  gestures: Map<string, Gesture>;
  pending: Map<string, PendingControlWrite>;
  scheduler: LiveScheduler;
  sequence: number;
  cancel: (() => void) | null;
  scheduled: boolean;
  lastFailure: string | null;
  health: ControlSyncState["health"];
  reconcile: ControlSyncState["reconcile"];
  unsupportedEvents: Set<number>;
}

const IMMEDIATE: LiveScheduler = {
  /** Runs the callback now for callers without a real worker timer. */
  schedule: (callback) => {
    callback();
    return () => undefined;
  },
};

const hostSync = new WeakMap<LiveHost, HostSync>();

/** Returns the per-host sync state. */
function syncOf(host: LiveHost): HostSync {
  let sync = hostSync.get(host);
  if (sync === undefined) {
    sync = {
      gestures: new Map(),
      pending: new Map(),
      scheduler: host.scheduler ?? IMMEDIATE,
      sequence: 0,
      cancel: null,
      scheduled: false,
      lastFailure: null,
      health: host.notificationsActive === false ? "poll" : "events",
      reconcile: { needed: false, lastAtMs: null, reason: null },
      unsupportedEvents: new Set(),
    };
    hostSync.set(host, sync);
  }
  return sync;
}

/** Returns the queue key for a control target. */
function targetKey(target: ControlTarget): string {
  return `${target.dsp}:${target.id}:${target.key}`;
}

/** Reports whether two byte arrays contain the same bytes. */
function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((byte, at) => byte === right[at]);
}

/** Writes one control to the unit; the local baseline was already updated optimistically. */
function writeControl(host: LiveHost, control: ResolvedControl): void {
  const { target } = control;
  if (target.kind === "bypass") host.editor.setBlockEnabled(target.wireBlock, Boolean(control.value));
  else host.editor.setBlockParam(target.wireBlock, target.paramIndex ?? 0, control.value, { float: control.float });
  host.currentPreset.modified = true;
  host.blob = encode(host.magic, host.sections, host.blob);
}

/** Records one previous snapshot as an undo step. */
function recordUndo(host: LiveHost, before: Uint8Array): void {
  if (sameBytes(before, host.blob)) return;
  host.undoBlobs.push(before);
  if (host.undoBlobs.length > 40) host.undoBlobs.splice(0, host.undoBlobs.length - 40);
  host.redoBlobs.length = 0;
  host.state.undoAt = host.undoBlobs.length;
  host.state.redo = false;
}

/** Closes an open gesture and records its one undo snapshot. */
function closeGesture(host: LiveHost, sync: HostSync, key: string): void {
  const gesture = sync.gestures.get(key);
  if (gesture === undefined || gesture.saved) return;
  if (gesture.beforeBlob !== null) recordUndo(host, gesture.beforeBlob);
  gesture.saved = true;
  sync.gestures.delete(key);
}

/** Removes a record once it has no desired, in-flight or unconfirmed work. */
function prune(sync: HostSync, key: string): void {
  const record = sync.pending.get(key);
  if (record === undefined) return;
  if (record.desired === null && record.inFlight === null && record.outstanding.length === 0) {
    sync.pending.delete(key);
  }
}

/** Returns whether any target has a desired value waiting to be sent. */
function hasDesired(sync: HostSync): boolean {
  for (const record of sync.pending.values()) if (record.desired !== null) return true;
  return false;
}

/** Queues one latest-wins value for a target and wakes the drain. */
function queueValue(host: LiveHost, sync: HostSync, control: ResolvedControl): void {
  const key = targetKey(control.target);
  let record = sync.pending.get(key);
  if (record === undefined) {
    record = {
      target: control.target,
      desired: null,
      inFlight: null,
      outstanding: [],
      confirmed: null,
      lastSentAtMs: null,
      failure: null,
    };
    sync.pending.set(key, record);
  }
  sync.sequence += 1;
  record.desired = { value: control.value, seq: sync.sequence };
  record.failure = null;
  host.currentPreset.modified = true;
  wake(host, sync);
}

/** Schedules one queue drain, collapsing repeated wakes into one pending callback. */
function wake(host: LiveHost, sync: HostSync): void {
  if (sync.scheduled) return;
  sync.scheduled = true;
  const cancel = sync.scheduler.schedule(() => {
    sync.scheduled = false;
    sync.cancel = null;
    drainOne(host, sync);
    if (hasDesired(sync)) wake(host, sync);
  });
  if (sync.scheduled) sync.cancel = cancel;
}

/** Sends the latest desired value for one target, then refreshes its confirmation state. */
function drainOne(host: LiveHost, sync: HostSync): void {
  for (const [key, record] of sync.pending) {
    if (record.inFlight !== null || record.desired === null) continue;
    sendDesired(host, sync, key, record, record.desired);
    prune(sync, key);
    return;
  }
}

/** Sends one queued value, records it as outstanding and handles a transport refusal. */
function sendDesired(
  host: LiveHost,
  sync: HostSync,
  key: string,
  record: PendingControlWrite,
  desired: QueuedControlValue,
): void {
  const block = host.state.blocks.find((item) => item.dsp === record.target.dsp && item.id === record.target.id);
  const control = block === undefined ? null : resolveControl(host, block, record.target.key, desired.value);
  if (control === null) {
    record.desired = null;
    host.unitReconcilePending = true;
    return;
  }
  if (sameSentValue(record, desired)) {
    clearDesired(record, desired);
    return;
  }
  host.syncTrace?.mark("write", `${targetKey(record.target)} seq=${desired.seq}`);
  record.inFlight = { ...desired, sentAtMs: host.clock.nowSeconds() };
  try {
    writeControl(host, control);
    markSent(sync, record, desired, host.clock.nowSeconds());
  } catch (error) {
    markRefused(host, sync, record, desired, error, host.clock.nowSeconds());
  }
}

/** Checks whether the latest sent or confirmed value already matches the desired one. */
function sameSentValue(record: PendingControlWrite, desired: QueuedControlValue): boolean {
  const last = record.outstanding.at(-1)?.value;
  return last !== undefined ? last === desired.value : record.confirmed?.value === desired.value;
}

/** Drops the desired value when the sent value is still the latest accepted one. */
function clearDesired(record: PendingControlWrite, desired: QueuedControlValue): void {
  if (record.desired?.seq === desired.seq) record.desired = null;
}

/** Records one value that the transport accepted in the bounded outstanding FIFO. */
function markSent(sync: HostSync, record: PendingControlWrite, desired: QueuedControlValue, now: number): void {
  record.inFlight = null;
  record.lastSentAtMs = now;
  clearDesired(record, desired);
  record.outstanding.push({ ...desired, sentAtMs: now });
  if (record.outstanding.length > 8) record.outstanding.shift();
  record.failure = null;
  sync.lastFailure = null;
}

/** Records a refused write, asks for one reconcile and reports it once per burst. */
function markRefused(
  host: LiveHost,
  sync: HostSync,
  record: PendingControlWrite,
  desired: QueuedControlValue,
  error: unknown,
  now: number,
): void {
  record.inFlight = null;
  clearDesired(record, desired);
  record.failure = { text: error instanceof Error ? error.message : String(error), atMs: now };
  announceFailure(host, sync, record.failure.text);
}

/** Tells the page once per failure burst and asks for one verified reconcile. */
function announceFailure(host: LiveHost, sync: HostSync, text: string): void {
  if (sync.lastFailure === text) return;
  sync.lastFailure = text;
  sync.health = "degraded";
  sync.reconcile = { needed: true, lastAtMs: sync.reconcile.lastAtMs, reason: text };
  host.push(...host.notice(`The Helix refused a control change (${text}). Reloading its state.`));
  host.unitReconcilePending = true;
}

/** Accepts one eligible control change; returns false when the action must use the full-buffer path. */
export function acceptControlChange(
  host: LiveHost,
  block: SessionBlock,
  key: string,
  value: unknown,
  phase: string | null | undefined,
  previous: Uint8Array,
): boolean {
  const control = resolveControl(host, block, key, value);
  if (control === null) return false;
  const normalized = phase === "begin" || phase === "move" || phase === "end" ? phase : "single";
  const sync = syncOf(host);
  const id = targetKey(control.target);
  host.syncTrace?.mark("input", `${id} value=${String(control.value)} phase=${normalized}`);
  if (normalized === "begin") {
    closeGesture(host, sync, id);
    sync.gestures.set(id, {
      gestureId: `gesture-${sync.sequence + 1}`,
      target: control.target,
      beforeBlob: previous.slice(),
      changed: false,
      saved: false,
      startedAtMs: host.clock.nowSeconds() * 1000,
    });
  }
  const nextBlob = encode(host.magic, host.sections, host.blob);
  if (!sameBytes(previous, nextBlob)) queueValue(host, sync, control);
  const gesture = sync.gestures.get(id);
  if (gesture !== undefined && !sameBytes(previous, nextBlob)) gesture.changed = true;
  host.blob = nextBlob;
  if (normalized === "end") closeGesture(host, sync, id);
  if (normalized === "single") recordUndo(host, previous);
  return true;
}

/** Consumes an echo for a queued write, or adopts a unit-originated value with no outstanding write. */
export function acknowledgeUnitControl(
  host: LiveHost,
  change: UnitChange,
): "confirmed" | "settled" | "adopted" | "none" {
  if (change.kind !== "value" && change.kind !== "bypass") return "none";
  const value = change.value;
  const location = unitControlLocation(host, change);
  if (location === null) return "none";
  const target = controlTargetOf(host, location.block, location.key);
  if (target === null) return "none";
  const sync = syncOf(host);
  const key = targetKey(target);
  const record = sync.pending.get(key);
  const now = host.clock.nowSeconds();
  if (record !== undefined && (record.inFlight !== null || record.outstanding.length > 0)) {
    record.outstanding.shift();
    record.confirmed = { value, atMs: now };
    if (record.desired !== null || record.inFlight !== null || record.outstanding.length > 0) return "confirmed";
    prune(sync, key);
    return "settled";
  }
  if (record !== undefined) {
    record.desired = null;
    record.outstanding.length = 0;
    prune(sync, key);
  }
  return "adopted";
}

/** Removes older pending values after a unit-originated change wins; no local write is sent. */
export function clearUnitControl(host: LiveHost, change: UnitChange): void {
  const location = unitControlLocation(host, change);
  if (location === null) return;
  const target = controlTargetOf(host, location.block, location.key);
  if (target === null) return;
  const sync = hostSync.get(host);
  if (sync === undefined) return;
  sync.pending.delete(targetKey(target));
}

/** Clears outstanding confirmation timeouts once and asks the caller to reconcile with unit truth. */
export function expireControlWrites(host: LiveHost): boolean {
  const sync = hostSync.get(host);
  if (sync === undefined) return false;
  const now = host.clock.nowSeconds();
  let expired = false;
  for (const [key, record] of sync.pending) {
    if (record.outstanding.length === 0 || record.lastSentAtMs === null) continue;
    if (now - record.lastSentAtMs < 0.35) continue;
    record.outstanding.length = 0;
    record.desired = null;
    record.failure = { text: "The Helix did not confirm the control change.", atMs: now };
    announceFailure(host, sync, record.failure.text);
    sync.pending.delete(key);
    expired = true;
  }
  return expired;
}

/** Updates the unit-change reconcile diagnostics before a caller performs a full reconcile. */
export function noteReconcileNeeded(host: LiveHost, reason: string): void {
  const sync = syncOf(host);
  sync.reconcile = { needed: true, lastAtMs: sync.reconcile.lastAtMs, reason };
}

/** Records an unsupported notification family as a degraded, reconciling event. */
export function noteUnsupportedUnitEvent(host: LiveHost, eventId: number): void {
  const sync = syncOf(host);
  if (sync.unsupportedEvents.size >= 16) {
    const oldest = sync.unsupportedEvents.values().next().value;
    if (oldest !== undefined) sync.unsupportedEvents.delete(oldest);
  }
  sync.unsupportedEvents.add(eventId);
  sync.health = "degraded";
  noteReconcileNeeded(host, `unsupported event ${eventId}`);
}

/** Marks a reconcile complete and returns the health state to the active notification path. */
export function markReconciled(host: LiveHost): void {
  const sync = syncOf(host);
  sync.reconcile = { ...sync.reconcile, needed: false, lastAtMs: host.clock.nowSeconds() };
  sync.health = host.notificationsActive === false ? "poll" : "events";
  sync.lastFailure = null;
}

/** Returns the session's current control ordering, confirmation and health state. */
export function controlSyncStateOf(host: LiveHost): ControlSyncState {
  const sync = syncOf(host);
  return {
    epoch: host.syncEpoch ?? "",
    revision: host.syncRevision ?? 0,
    pending: sync.pending,
    gestures: sync.gestures,
    health: sync.health,
    reconcile: sync.reconcile,
    unsupportedEvents: sync.unsupportedEvents,
  };
}

/** Sends every not-yet-sent desired value before an action that cannot include it in its own blob. */
export function flushControlWrites(host: LiveHost): void {
  const sync = hostSync.get(host);
  if (sync === undefined) return;
  sync.cancel?.();
  sync.cancel = null;
  sync.scheduled = false;
  let guard = 0;
  while (hasDesired(sync) && guard < 256) {
    drainOne(host, sync);
    guard += 1;
  }
  if (hasDesired(sync)) wake(host, sync);
}

/** Drops queued values, outstanding echoes and open gestures when a buffer is replaced or the session closes. */
export function forgetControlSync(host: LiveHost): void {
  const sync = hostSync.get(host);
  if (sync === undefined) return;
  sync.cancel?.();
  sync.cancel = null;
  sync.scheduled = false;
  sync.gestures.clear();
  sync.pending.clear();
  sync.lastFailure = null;
}
