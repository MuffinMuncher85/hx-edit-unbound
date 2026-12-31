// The live session's snapshot recall, snapshot-value edits and tempo, written into the unit's blob.

import type { ServerMessage } from "../../../shared/protocol/messages";
import { isRecord } from "../catalog/catalogRecord";
import { K_SNAPSHOTS, K_TEMPO, SNAPSHOT_TEMPO, setBlockEnabled, setBlockValue } from "../helix/helixBlob";
import {
  applySnapshot,
  setSnapshotEnabled,
  setSnapshotValue,
  snapshotIndex,
  snapshotRecord,
} from "../helix/helixSnapshots";
import { asMap } from "../helix/wireMsgpack";
import type { SessionBlock } from "../session/types";
import { entryOf, gridIndexOf, topologyWord } from "./liveBlobRead";
import { paramUnitValue } from "./liveParamValue";
import { LiveError, type LiveHost } from "./liveTypes";

/** Implements the `selectedIs` helper in the live snapshot actions module. */
function selectedIs(host: LiveHost, block: SessionBlock): boolean {
  const selected = host.state.selected;
  return selected !== null && selected !== undefined && selected.dsp === block.dsp && selected.id === block.id;
}

/** Implements the `snapshotAction` helper in the live snapshot actions module. */
export function snapshotAction(host: LiveHost, value: unknown): ServerMessage[] {
  const count = host.state.snapshots.length;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value >= count) {
    return host.notice("Invalid snapshot.");
  }
  if (value === (host.state.snapshot ?? 0)) return host.messages();
  const previous = host.blob;
  try {
    applySnapshot(host.sections, value);
  } catch (error) {
    return host.notice(error instanceof Error ? error.message : String(error));
  }
  host.state.snapshot = value;
  host.state.blocks = host.deviceBlocks();
  host.state.topology = [topologyWord(host.sections, 0), topologyWord(host.sections, 1)];
  host.snapshotValues = host.deviceSnapshots(host.state.blocks);
  host.syncSelected();
  host.commitBlob(previous);
  host.refresh();
  return host.messages();
}

/** Implements the `snapValueAction` helper in the live snapshot actions module. */
export function snapValueAction(host: LiveHost, block: SessionBlock, value: unknown): ServerMessage[] {
  if (!isRecord(value)) return host.notice("Invalid snapshot value.");
  const index = value.snapshot;
  const count = host.state.snapshots.length;
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= count) {
    return host.notice("The snapshot is not in the unit’s preset.");
  }
  if (!selectedIs(host, block)) return host.notice("Select the block before editing its snapshots.");
  const key = value.key;
  const newValue = value.value;
  const current = host.state.snapshot ?? snapshotIndex(host.sections);
  const position = gridIndexOf(block);
  const previous = host.blob;
  if (key === "@enabled") {
    const failure = applySnapshotEnabled(host, block, index, current, position, newValue);
    if (failure) return host.notice(failure);
  } else {
    const failure = applySnapshotParam(host, block, index, current, position, key, newValue);
    if (failure) return host.notice(failure);
  }
  host.commitBlob(previous);
  host.refresh();
  return host.messages();
}

/** Applies the snapshot enabled. */
function applySnapshotEnabled(
  host: LiveHost,
  block: SessionBlock,
  index: number,
  current: number,
  position: number | null,
  newValue: unknown,
): string | null {
  const model = host.catalog.models?.[block.model] ?? {};
  if (!model.bypass || typeof newValue !== "boolean") return "Invalid bypass value.";
  if (position === null || !setSnapshotEnabled(host.sections, index, block.dsp, position, newValue)) {
    return "The unit has no snapshot record for that block.";
  }
  if (index !== current) return null;
  const entry = entryOf(host.sections, block);
  if (!(entry instanceof Map)) return "That block is not in the unit’s preset.";
  setBlockEnabled(entry, newValue);
  block.enabled = newValue;
  return null;
}

/** Applies the snapshot param. */
function applySnapshotParam(
  host: LiveHost,
  block: SessionBlock,
  index: number,
  current: number,
  position: number | null,
  key: unknown,
  newValue: unknown,
): string | null {
  if (typeof key !== "string") return "That parameter is not on this model.";
  let typed;
  try {
    typed = paramUnitValue(host, block, key, newValue);
  } catch (error) {
    if (error instanceof LiveError) return error.message;
    throw error;
  }
  if (position === null) return "The unit has no snapshot record for that parameter.";
  const record = snapshotRecord(host.sections, block.dsp, position, typed.index);
  if (!record) return "That parameter is not moved by snapshots on this preset.";
  if (!setSnapshotValue(host.sections, index, record.row, typed.value)) {
    return "The unit has no snapshot record for that parameter.";
  }
  if (index !== current) return null;
  const entry = entryOf(host.sections, block);
  if (!(entry instanceof Map)) return "That block is not in the unit’s preset.";
  setBlockValue(entry, typed.index, typed.value);
  block.values ??= {};
  block.values[key] = typed.value;
  return null;
}

/** Implements the `tempoAction` helper in the live snapshot actions module. */
export function tempoAction(host: LiveHost, value: unknown): ServerMessage[] {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 40 || value > 250) {
    return host.notice("The tempo must be between 40 and 250 BPM.");
  }
  const previous = host.blob;
  const section = asMap(host.sections.get(5));
  if (!section) return host.notice("The unit’s preset has no tempo section.");
  section.set(K_TEMPO, Number(value));
  host.state.tempo = Number(value);
  setSnapshotTempos(host, Number(value));
  host.commitBlob(previous);
  host.refresh();
  return host.messages();
}

/** Sets the snapshot tempos. */
function setSnapshotTempos(host: LiveHost, value: number): void {
  const snapshots = asMap(host.sections.get(10))?.get(K_SNAPSHOTS);
  if (!Array.isArray(snapshots)) return;
  for (const snapshot of snapshots) {
    if (snapshot instanceof Map) snapshot.set(SNAPSHOT_TEMPO, value);
  }
}
