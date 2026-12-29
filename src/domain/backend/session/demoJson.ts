// The Workbench demo preset JSON document and its import (demo_session.preset_document/import_document).

import type { ServerMessage } from "../../../shared/protocol/messages";
import { isRecord } from "../catalog/catalogRecord";
import type { UnknownRecord } from "../library/types";
import { clone, isFiniteNumber, isWholeNumber } from "./bytes";
import { attachSideSlots, makeSnapshotValues } from "./demoLibrary";
import { demoState } from "./demoState";
import { validateAssignments, validateImportBlocks, importedSnapshotValues } from "./demoJsonValidate";
import { lookView } from "./look";
import type { DemoAssignment, DemoContext, SessionBlock, SnapshotValueRecord } from "./types";

export const PRESET_FORMAT = "hx-edit-unbound-demo";

export interface DemoPresetDocument {
  format: string;
  version: number;
  preset: { name: string; tempo: number };
  blocks: SessionBlock[];
  snapshots: string[];
  snapshot: number;
  snapshotValues: SnapshotValueRecord[];
  settings: UnknownRecord;
  assignments: Record<string, DemoAssignment>;
}

/** Implements the `presetDocument` helper in the demo JSON module. */
export function presetDocument(ctx: DemoContext): DemoPresetDocument {
  const identities = new Set(
    ctx.state.blocks.filter((block) => String(block.id).startsWith("block")).map((block) => `${block.dsp}:${block.id}`),
  );
  const blocks = ctx.state.blocks.filter((block) => String(block.id).startsWith("block")).map((block) => clone(block));
  const snapshotValues = ctx.snapshotValues.map((records) => {
    const kept: SnapshotValueRecord = {};
    for (const [key, record] of Object.entries(records)) {
      if (identities.has(key)) kept[key] = clone(record);
    }
    return kept;
  });
  const assignments: Record<string, DemoAssignment> = {};
  for (const [key, value] of Object.entries(ctx.demoAssignments)) {
    if (identities.has(key)) assignments[key] = clone(value);
  }
  return {
    format: PRESET_FORMAT,
    version: 1,
    preset: { name: ctx.state.preset.name, tempo: ctx.state.tempo },
    blocks,
    snapshots: [...ctx.state.snapshots],
    snapshot: ctx.state.snapshot,
    snapshotValues,
    settings: clone(ctx.settings),
    assignments,
  };
}

/** Implements the `validSnapshots` helper in the demo JSON module. */
function validSnapshots(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= 8 &&
    value.every((item) => typeof item === "string" && item.trim().length > 0 && item.length <= 16)
  );
}

/** Checks the document shape. */
function checkDocumentShape(document: UnknownRecord): string | null {
  const preset = document.preset;
  const name = isRecord(preset) ? preset.name : undefined;
  const tempo = isRecord(preset) && "tempo" in preset ? preset.tempo : 112;
  const snapshots = document.snapshots;
  const selected = document.snapshot === undefined ? 0 : document.snapshot;
  const rawBlocks = document.blocks;
  const nameOk = typeof name === "string" && name.trim().length > 0 && name.length <= 40;
  const tempoOk = isFiniteNumber(tempo) && tempo >= 20 && tempo <= 300;
  const snapshotOk = validSnapshots(snapshots);
  const selectedOk = isWholeNumber(selected) && snapshotOk && selected >= 0 && selected < snapshots.length;
  const blocksOk = Array.isArray(rawBlocks) && rawBlocks.length <= 16;
  if (!nameOk || !tempoOk || !snapshotOk || !selectedOk || !blocksOk) {
    return "Invalid preset JSON: check the name, tempo, snapshots and blocks.";
  }
  return null;
}

/** Implements the `importedSettingsOf` helper in the demo JSON module. */
function importedSettingsOf(rawSettings: UnknownRecord): UnknownRecord {
  const imported: UnknownRecord = {};
  for (const key of ["floorLook", "presetLooks"]) {
    if (key in rawSettings) imported[key] = clone(rawSettings[key]);
  }
  return imported;
}

/** Implements the `replaceSettings` helper in the demo JSON module. */
function replaceSettings(settings: UnknownRecord, imported: UnknownRecord): void {
  for (const key of Object.keys(settings)) delete settings[key];
  Object.assign(settings, imported);
}

/** Builds the values. */
function buildValues(
  ctx: DemoContext,
  blocks: SessionBlock[],
  allBlocks: SessionBlock[],
  count: number,
  rawValues: unknown,
): { values?: SnapshotValueRecord[]; error?: ServerMessage[] } {
  const imported = importedSnapshotValues(ctx, blocks, count, rawValues);
  if (imported?.error) return { error: ctx.notice(imported.error) };
  const base = makeSnapshotValues(ctx.catalog, allBlocks, count);
  if (imported?.values) {
    imported.values.forEach((records, index) => {
      const target = base[index];
      if (target) Object.assign(target, records);
    });
  }
  return { values: base };
}

/** Imports the document. */
export function importDocument(ctx: DemoContext, document: unknown): ServerMessage[] {
  if (!isRecord(document) || document.format !== PRESET_FORMAT || document.version !== 1) {
    return ctx.notice("Unsupported JSON: import a preset exported by the Workbench demo.");
  }
  const rawSettings = document.settings === undefined ? {} : document.settings;
  if (!isRecord(rawSettings)) return ctx.notice("Invalid preset JSON: malformed look preferences.");
  const shapeError = checkDocumentShape(document);
  if (shapeError) return ctx.notice(shapeError);
  const validation = validateImportBlocks(ctx, document.blocks);
  if (validation.error) return ctx.notice(validation.error);
  const blocks = validation.blocks;
  const assignments = validateAssignments(ctx, blocks, document.assignments === undefined ? {} : document.assignments);
  if (!assignments) return ctx.notice("Invalid preset JSON: controller assignments refused.");
  const preset = document.preset as UnknownRecord;
  const name = String(preset.name).trim();
  const snapshots = (document.snapshots as string[]).slice();
  const selected = isWholeNumber(document.snapshot) ? document.snapshot : 0;
  const base = demoState(ctx.catalog);
  const endpoints = base.blocks.filter((block) => !String(block.id).startsWith("block"));
  const newState = demoState(ctx.catalog);
  newState.blocks = [...endpoints, ...blocks];
  newState.snapshots = snapshots;
  newState.snapshot = selected;
  newState.tempo = Number(preset.tempo === undefined ? 112 : preset.tempo);
  newState.preset = { setlist: 0, number: 0, name };
  newState.presets = [name, "German Lead - Offline Demo"];
  newState.undoAt = 0;
  newState.redo = false;
  const built = buildValues(ctx, blocks, newState.blocks, snapshots.length, document.snapshotValues);
  if (built.error) return built.error;
  const values = built.values ?? [];
  const importedSettings = importedSettingsOf(rawSettings);
  ctx.state = newState;
  ctx.snapshotValues = values;
  replaceSettings(ctx.settings, importedSettings);
  ctx.look = lookView(ctx.settings);
  ctx.demoAssignments = assignments;
  attachSideSlots(ctx);
  const first = blocks[0];
  ctx.state.selected = first ? { dsp: first.dsp, id: first.id } : null;
  ctx.undoStack = [];
  ctx.redoStack = [];
  ctx.syncSelected();
  return ctx.messages();
}
