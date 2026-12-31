// Applies verified unit notifications and reconciles anything that needs a full read from the unit.

import type { ServerMessage } from "../../../shared/protocol/messages";
import type { UsbValue } from "../usb/types";
import {
  acknowledgeUnitControl,
  forgetControlSync,
  markReconciled,
  noteReconcileNeeded,
  noteUnsupportedUnitEvent,
} from "./liveControlSync";
import { applyUnitControl, parseUnitNotice } from "./liveDeviceEvents";
import type { UnitChange } from "./liveSyncTypes";
import type { LiveHost } from "./liveTypes";

/** Reports whether two byte arrays contain the same bytes. */
function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  return left.every((byte, index) => byte === right[index]);
}

/** Applies value notifications and falls back to a full reconcile for anything unverified. */
export function consumeUnitNotifications(host: LiveHost, notices: UsbValue[]): ServerMessage[] {
  let changed = false;
  let reconcile = false;
  for (const raw of notices) {
    const result = consumeNotification(host, raw);
    if (result === "changed") changed = true;
    if (result === "reconcile") reconcile = true;
  }
  if (reconcile) return reconcileUnitWithDevice(host);
  return changed ? host.messages() : [];
}

/** Classifies and applies one raw unit notification. */
function consumeNotification(host: LiveHost, raw: UsbValue): "changed" | "confirmed" | "reconcile" {
  const change = parseUnitNotice(raw);
  if (change.kind === "value" || change.kind === "bypass") return applyValueNotification(host, change);
  if (change.kind === "completion") return "confirmed";
  if (change.kind === "presetLoaded") noteReconcileNeeded(host, "preset loaded");
  else noteUnsupportedUnitEvent(host, change.eventId);
  return "reconcile";
}

/** Applies one value notification and reports its effect on the visible state. */
function applyValueNotification(host: LiveHost, change: UnitChange): "changed" | "confirmed" | "reconcile" {
  const outcome = acknowledgeUnitControl(host, change);
  if (outcome === "none") {
    noteReconcileNeeded(host, "unverified unit value");
    return "reconcile";
  }
  if (outcome === "confirmed") return "confirmed";
  const before = host.blob;
  if (!applyUnitControl(host, change)) {
    noteReconcileNeeded(host, "unit value could not be applied");
    return "reconcile";
  }
  return bytesEqual(before, host.blob) ? "confirmed" : "changed";
}

/** Reconciles the session with unit truth after a preset, unknown or expired notification. */
export function reconcileUnitWithDevice(host: LiveHost): ServerMessage[] {
  forgetControlSync(host);
  host.unitReconcilePending = false;
  const current = host.editor.current();
  const samePreset =
    current.setlist === host.currentPreset.setlist &&
    current.preset === host.currentPreset.preset &&
    current.name === host.currentPreset.name;
  if (!samePreset) {
    host.undoBlobs.length = 0;
    host.redoBlobs.length = 0;
    host.looking = null;
    host.currentPreset = current;
    host.adopt(host.editor.editBuffer());
    markReconciled(host);
    return host.messages();
  }
  const blob = host.editor.editBuffer();
  if (bytesEqual(blob, host.blob) && Boolean(current.modified) === Boolean(host.currentPreset.modified)) {
    markReconciled(host);
    return [];
  }
  host.currentPreset = current;
  host.adopt(blob);
  host.currentPreset.modified = Boolean(current.modified);
  markReconciled(host);
  return host.messages();
}
