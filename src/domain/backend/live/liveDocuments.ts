// The live preset-JSON round trip: the edit-buffer blob plus the page's blocks, snapshots and assignments.

import type { ServerMessage } from "../../../shared/protocol/messages";
import { isRecord } from "../catalog/catalogRecord";
import { SECTION_DSP, blockModel, decode, grid, isBlock } from "../helix/helixBlob";
import { base64Decode, base64Encode, clone } from "../session/bytes";
import type { SessionBlock, SnapshotValueRecord } from "../session/types";
import { symbolOf } from "./liveModels";
import type { LiveHost } from "./liveTypes";

export const PRESET_FORMAT = "hx-edit-unbound-demo";

export interface LivePresetDocument {
  format: string;
  version: number;
  blob: string;
  preset: { name: string; tempo: number };
  blocks: SessionBlock[];
  snapshots: string[];
  snapshot: number;
  snapshotValues: SnapshotValueRecord[];
  settings: Record<string, unknown>;
  assignments: Record<string, unknown>;
}

/** Implements the `presetDocument` helper in the live documents module. */
export function presetDocument(host: LiveHost): LivePresetDocument {
  const blocks = host.state.blocks.filter((block) => String(block.id).startsWith("block")).map((block) => clone(block));
  const identities = new Set(blocks.map((block) => host.identity(block)));
  const assignments = collectAssignments(host, blocks);
  return {
    format: PRESET_FORMAT,
    version: 1,
    blob: base64Encode(host.blob),
    preset: {
      name: host.state.preset.name ?? "",
      tempo: host.state.tempo ?? 120,
    },
    blocks,
    snapshots: [...host.state.snapshots],
    snapshot: host.state.snapshot,
    snapshotValues: host.snapshotValues.map((records) => clone(recordsWithin(records, identities))),
    settings: clone(host.settings),
    assignments,
  };
}

/** Implements the `recordsWithin` helper in the live documents module. */
function recordsWithin(records: SnapshotValueRecord, identities: ReadonlySet<string>): SnapshotValueRecord {
  const out: SnapshotValueRecord = {};
  for (const [identity, record] of Object.entries(records)) {
    if (identities.has(identity)) out[identity] = record;
  }
  return out;
}

/** Collects the assignments. */
function collectAssignments(host: LiveHost, blocks: readonly SessionBlock[]): Record<string, unknown> {
  const assignments: Record<string, unknown> = {};
  const selected = clone(host.state.selected);
  for (const block of blocks) {
    host.state.selected = { dsp: block.dsp, id: block.id };
    host.syncSelected();
    assignments[host.identity(block)] = clone(host.state.assign ?? {});
  }
  host.state.selected = selected;
  try {
    host.syncSelected();
  } catch {
    // The selected block may no longer have a record; the caller only needs the assignments above.
  }
  return assignments;
}

/** Implements the `documentBlob` helper in the live documents module. */
function documentBlob(document: Record<string, unknown>): Uint8Array | null {
  const encoded = document.blob;
  if (typeof encoded !== "string" || encoded.length > 4 * 1024 * 1024) return null;
  return base64Decode(encoded);
}

/** Implements the `declaredByUnit` helper in the live documents module. */
function declaredByUnit(host: LiveHost, raw: Uint8Array): boolean {
  const { sections } = decode(raw);
  return SECTION_DSP.every((dsp) => grid(sections, dsp).every((entry) => entryDeclared(host, entry)));
}

/** Implements the `entryDeclared` helper in the live documents module. */
function entryDeclared(host: LiveHost, entry: unknown): boolean {
  if (!isBlock(entry)) return true;
  const modelId = blockModel(entry);
  return modelId >= 0 && modelId < host.models.table.length && symbolOf(host.models, modelId) !== "";
}

/** Imports the document. */
export function importDocument(host: LiveHost, document: unknown): ServerMessage[] {
  if (!isRecord(document) || document.format !== PRESET_FORMAT || document.version !== 1) {
    return host.notice("Unsupported preset JSON.");
  }
  const raw = documentBlob(document);
  if (raw === null) return host.notice("Demo-format preset JSON cannot be loaded in the live session yet.");
  let valid = false;
  try {
    valid = declaredByUnit(host, raw);
  } catch {
    return host.notice("The live edit-buffer data in that preset JSON could not be read.");
  }
  if (!valid) return host.notice("That preset JSON uses a model this unit has not declared.");
  try {
    host.editor.setEditBuffer(raw, 0.4);
  } catch (error) {
    return host.notice(
      `The unit did not take the preset JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  host.undoBlobs.length = 0;
  host.redoBlobs.length = 0;
  host.adopt(raw);
  host.currentPreset.modified = true;
  return host.messages();
}
