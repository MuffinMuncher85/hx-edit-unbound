// Live control writes: send one parameter or bypass as the gesture happens and keep one undo snapshot per gesture.

import { encode } from "../helix/helixBlob";
import type { SessionBlock } from "../session/types";
import { gridIndexOf } from "./liveBlobRead";
import { paramUnitValue } from "./liveParamValue";
import type { LiveHost } from "./liveTypes";

interface ControlTarget {
  dsp: number;
  id: string;
  key: string;
  kind: "param" | "bypass";
  paramIndex?: number;
  wireBlock: number;
}

interface ResolvedControl {
  target: ControlTarget;
  value: boolean | number;
  float: boolean;
}

interface GestureRecord {
  before: Uint8Array;
  saved: boolean;
}

interface HostSync {
  gestures: Map<string, GestureRecord>;
}

const hostSync = new WeakMap<LiveHost, HostSync>();

/** Returns the per-host gesture state. */
function syncOf(host: LiveHost): HostSync {
  let sync = hostSync.get(host);
  if (sync === undefined) {
    sync = { gestures: new Map() };
    hostSync.set(host, sync);
  }
  return sync;
}

/** Returns the queue key for a control target. */
function targetKey(target: ControlTarget): string {
  return `${target.dsp}:${target.id}:${target.key}`;
}

/** Resolves one editable control to its unit write shape, or null for a full-buffer action. */
function resolveControl(host: LiveHost, block: SessionBlock, key: string, value: unknown): ResolvedControl | null {
  if (key === "@stereo") return null;
  if (key === "@enabled") {
    if (typeof value !== "boolean") return null;
    const model = host.catalog.models?.[block.model] ?? {};
    if (!model.bypass || String(block.id).startsWith("input") || String(block.id).startsWith("output")) return null;
    const index = blockIndex(block);
    if (index === null) return null;
    return {
      target: { dsp: block.dsp, id: String(block.id), key, kind: "bypass", wireBlock: index },
      value,
      float: false,
    };
  }
  try {
    const typed = paramUnitValue(host, block, key, value);
    const index = blockIndex(block);
    if (index === null) return null;
    const param = host.catalog.models?.[block.model]?.params?.find((item) => item.id === key);
    return {
      target: { dsp: block.dsp, id: String(block.id), key, kind: "param", paramIndex: typed.index, wireBlock: index },
      value: typed.value,
      float: typeof typed.value === "number" && param?.whole !== true,
    };
  } catch {
    return null;
  }
}

/** Converts the block's grid place to the unit's numbered slot. */
function blockIndex(block: SessionBlock): number | null {
  const place = gridIndexOf(block);
  if (place === null) return null;
  return block.dsp * 20 + place;
}

/** Writes one control to the unit and refreshes the local baseline without a full-buffer command. */
function writeControl(host: LiveHost, control: ResolvedControl): void {
  const { target } = control;
  if (target.kind === "bypass") host.editor.setBlockEnabled(target.wireBlock, Boolean(control.value));
  else host.editor.setBlockParam(target.wireBlock, target.paramIndex ?? 0, control.value, { float: control.float });
  host.blob = encode(host.magic, host.sections, host.blob);
  host.currentPreset.modified = true;
  host.controlEchoUntil = host.clock.nowSeconds() + 0.25;
  host.unitReconcilePending = true;
}

/** Records one previous snapshot as an undo step. */
function recordUndo(host: LiveHost, before: Uint8Array): void {
  if (before.length === host.blob.length && before.every((byte, at) => byte === host.blob[at])) return;
  host.undoBlobs.push(before);
  if (host.undoBlobs.length > 40) host.undoBlobs.splice(0, host.undoBlobs.length - 40);
  host.redoBlobs.length = 0;
  host.state.undoAt = host.undoBlobs.length;
  host.state.redo = false;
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
  if (normalized === "begin") sync.gestures.set(id, { before: previous.slice(), saved: false });
  writeControl(host, control);
  if (normalized === "end") {
    const gesture = sync.gestures.get(id);
    if (gesture !== undefined && !gesture.saved) {
      recordUndo(host, gesture.before);
      gesture.saved = true;
    }
    sync.gestures.delete(id);
  }
  if (normalized === "single") recordUndo(host, previous);
  return true;
}

/** Drops open gesture snapshots when a buffer is replaced or the session closes. */
export function forgetControlSync(host: LiveHost): void {
  hostSync.delete(host);
}
