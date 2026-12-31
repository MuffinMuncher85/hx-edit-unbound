// In-memory demo library data: seed captures, side slots, snapshot-value presets and the import/export helpers.

import type { ServerMessage } from "../../../shared/protocol/messages";
import { asciiName, checkNam, dataGear, keepEnd } from "../library";
import { samplesFromWav } from "../ir";
import { base64Decode, base64Encode, basename, isRecordValue, isWholeNumber, stemOf } from "./bytes";
import { IR_BLOCK } from "./blockActions";
import { defaultValues } from "./demoState";
import { syncCaptureSlot } from "./libraryActions";
import { sha256 } from "./sha256";
import type {
  CaptureRow,
  DemoContext,
  NamConverterPort,
  ParamValue,
  SessionBlock,
  SessionCatalog,
  SnapshotBlockRecord,
  SnapshotValueRecord,
} from "./types";

interface SeedTarget {
  libraryEntries: DemoContext["libraryEntries"];
  namBytes: DemoContext["namBytes"];
}

interface ImportTarget extends DemoContext {
  namConverter?: NamConverterPort;
}

/** Implements the `seedBytes` helper in the demo library module. */
function seedBytes(name: string, gear: string): Uint8Array {
  return new TextEncoder().encode(
    `{"architecture": "WaveNet", "config": {}, "weights": [0.0], "metadata": {"gear_type": "${gear}", "demo_name": "${name}"}}`,
  );
}

/** Implements the `seedLibrary` helper in the demo library module. */
export function seedLibrary(target: SeedTarget): void {
  const seeds: [string, string, number][] = [
    ["Brit Gold Demo", "amp", 1],
    ["US Deluxe Demo", "amp", 2],
    ["Warm Bass Demo", "amp", 3],
  ];
  for (const [name, gear, slot] of seeds) {
    const data = seedBytes(name, gear);
    const identity = sha256(data);
    target.namBytes[identity] = data;
    checkNam(data);
    target.libraryEntries[identity] = {
      name,
      irName: name.slice(0, 20),
      gear,
      source: "file",
      added: "2026-12-07",
      irSlots: [slot],
      versionSlots: {},
      versions: {},
      defaultVersion: "original",
      slotState: "verified",
      rememberedSlots: [slot],
      pendingSlots: [],
      canTrain: false,
    };
  }
}

/** Implements the `entrySlots` helper in the demo library module. */
function entrySlots(entry: DemoContext["libraryEntries"][string] | undefined): number[] {
  const slots = entry?.["irSlots"];
  return Array.isArray(slots) ? slots.filter(isWholeNumber) : [];
}

/** Attaches the side slots. */
export function attachSideSlots(ctx: DemoContext): void {
  const rows = new Map(ctx.libraryView().rows.map((row) => [row.id, row]));
  const captures: CaptureRow[] = [];
  if ((ctx.catalog.nam ?? []).length > 0) {
    for (const [identity, entry] of Object.entries(ctx.libraryEntries)) {
      captures.push(...capturesForEntry(identity, entry, rows.get(identity)));
    }
  }
  ctx.state.captures = captures;
  ctx.state.irs =
    IR_BLOCK in (ctx.catalog.models ?? {})
      ? [
          { slot: 10, name: "Studio 1x12 IR" },
          { slot: 11, name: "Vintage 4x12 IR" },
        ]
      : [];
  ctx.state.otherCaptures = [];
}

/** Implements the `capturesForEntry` helper in the demo library module. */
function capturesForEntry(
  identity: string,
  entry: DemoContext["libraryEntries"][string],
  row: { icon?: string } | undefined,
): CaptureRow[] {
  return entrySlots(entry).map((slot) => ({
    slot,
    id: identity,
    name: entry.name,
    gear: entry.gear,
    icon: row?.icon ?? "",
  }));
}

/** Implements the `shiftedValues` helper in the demo library module. */
function shiftedValues(
  model: { params?: { id?: string; default?: ParamValue; min?: number; max?: number }[] },
  snapshot: number,
): Record<string, ParamValue> {
  const values = defaultValues(model);
  if (snapshot === 0) return values;
  for (const param of model.params ?? []) {
    const key = param.id;
    if (!key) continue;
    const value = values[key];
    if (typeof value !== "number" || typeof param.min !== "number" || typeof param.max !== "number") continue;
    values[key] = Math.min(param.max, Math.max(param.min, value + (param.max - param.min) * snapshot * 0.06));
  }
  return values;
}

/** Creates the snapshot values. */
export function makeSnapshotValues(
  catalog: SessionCatalog,
  blocks: readonly SessionBlock[],
  count: number,
): SnapshotValueRecord[] {
  const result: SnapshotValueRecord[] = [];
  for (let snapshot = 0; snapshot < count; snapshot += 1) {
    const records: SnapshotValueRecord = {};
    for (const block of blocks) {
      const model = catalog.models?.[block.model] ?? {};
      const record: SnapshotBlockRecord = {
        enabled: block.enabled ?? true,
        values: shiftedValues(model, snapshot),
      };
      records[`${block.dsp}:${block.id}`] = record;
    }
    result.push(records);
  }
  return result;
}

/** Adds the NAM entry. */
function addNamEntry(ctx: ImportTarget, data: Uint8Array, identity: string, filename: string): void {
  const title = stemOf(filename).slice(0, 100) || "NAM Demo";
  ctx.libraryEntries[identity] = {
    name: title,
    irName: title.slice(0, 20),
    gear: dataGear(data),
    source: "file",
    added: "2026-12-07",
    irSlots: [],
    versionSlots: {},
    versions: {},
    defaultVersion: "original",
    slotState: "unverified",
    rememberedSlots: [],
    pendingSlots: [],
    canTrain: false,
  };
  ctx.namBytes[identity] = data;
}

/** Returns the conversion message. */
function conversionMessage(error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error);
  if (detail.includes("no 3-channel WaveNet")) {
    return (
      "This full NAM is not directly compatible with the A2 Lite converter, which accepts 3-channel WaveNet models only. " +
      "Refining to Lite needs torch and neural-amp-modeler, which are not in this environment."
    );
  }
  return detail;
}

/** Imports the NAM data. */
export async function importNamData(ctx: ImportTarget, data: Uint8Array, filename: string): Promise<ServerMessage[]> {
  const name = basename(filename);
  if (!name.toLowerCase().endsWith(".nam") || data.length === 0) return ctx.notice("Choose a valid .nam file.");
  try {
    checkNam(data);
  } catch (error) {
    return ctx.notice(`NAM file refused: ${error instanceof Error ? error.message : String(error)}`);
  }
  const identity = sha256(data);
  if (!(identity in ctx.libraryEntries)) addNamEntry(ctx, data, identity, filename);
  const converter = ctx.namConverter;
  if (!converter || !converter.available()) {
    return [
      ...ctx.libraryMessage(),
      ...ctx.notice(
        `${name} was added to the temporary demo library. Floor conversion is unavailable: nam2ir.py is missing.`,
      ),
    ];
  }
  try {
    const wav = await converter.convert(data, name);
    ctx.namBytes[`${identity}.wav`] = wav;
    return [
      ...ctx.libraryMessage(),
      ...ctx.notice(
        `${name} was added to the temporary demo library; the A2 Lite conversion was tested as a 48 kHz WAV. ` +
          "The demo does not write to the Floor.",
      ),
    ];
  } catch (error) {
    return [
      ...ctx.libraryMessage(),
      ...ctx.notice(
        `${name} was added to the temporary demo library but was not converted for the Floor. ${conversionMessage(error)}`,
      ),
    ];
  }
}

/** Implements the `freeSlot` helper in the demo library module. */
function freeSlot(ctx: DemoContext): number | null {
  const used = new Set([...ctx.state.captures, ...ctx.state.irs].map((item) => item.slot));
  for (let slot = 1; slot < 128; slot += 1) {
    if (!used.has(slot)) return slot;
  }
  return null;
}

/** Imports the capture data. */
export async function importCaptureData(
  ctx: ImportTarget,
  data: Uint8Array,
  filename: string,
): Promise<ServerMessage[]> {
  const name = basename(filename);
  if (!name.toLowerCase().endsWith(".nam") || data.length === 0) return ctx.notice("Choose a valid .nam file.");
  const messages = await importNamData(ctx, data, filename);
  const identity = sha256(data);
  const entry = ctx.libraryEntries[identity];
  if (!entry) return messages;
  const slots = entrySlots(entry);
  if (slots.length > 0) return [...messages, ...ctx.notice(`${name} is already a demo capture in slot ${slots[0]}.`)];
  const slot = freeSlot(ctx);
  if (slot === null) return [...messages, ...ctx.notice("All 127 demo capture slots are full.")];
  syncCaptureSlot(ctx, identity, slot);
  return [
    ...messages,
    ...ctx.messages(),
    ...ctx.libraryMessage(),
    ...ctx.notice(`${name} was added to the demo captures in slot ${slot}. The demo does not write to the Floor.`),
  ];
}

/** Imports the IR data. */
export function importIrData(ctx: DemoContext, data: Uint8Array, filename: string): ServerMessage[] {
  const name = basename(filename);
  if (!name.toLowerCase().endsWith(".wav") || data.length === 0) {
    return ctx.notice("Choose a valid .wav impulse response.");
  }
  try {
    samplesFromWav(data);
  } catch (error) {
    return ctx.notice(`${name} is not a usable IR WAV: ${error instanceof Error ? error.message : String(error)}`);
  }
  const title = keepEnd(asciiName(stemOf(name)), 31);
  if (ctx.state.irs.some((item) => String(item.name ?? "").toLowerCase() === title.toLowerCase())) {
    return ctx.notice(`${title} is already a demo IR.`);
  }
  const slot = freeSlot(ctx);
  if (slot === null) return ctx.notice("All 127 demo IR slots are full.");
  ctx.state.irs.push({ slot, name: title });
  return [
    ...ctx.messages(),
    ...ctx.libraryMessage(),
    ...ctx.notice(`${title} was added to the demo IRs in slot ${slot}. The demo does not write to the Floor.`),
  ];
}

const PNG_HEADER = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

/** Imports the demo picture. */
export function importDemoPicture(ctx: DemoContext, value: unknown): ServerMessage[] {
  if (!isRecordValue(value) || typeof value.id !== "string" || !(value.id in ctx.libraryEntries)) {
    return ctx.notice("That demo capture was not found for this picture.");
  }
  if (value.data !== undefined && typeof value.data !== "string") return ctx.notice("Invalid image.");
  const raw = typeof value.data === "string" ? value.data : "";
  const data = base64Decode(raw);
  if (!data) return ctx.notice("Invalid image.");
  if (data.length > 4 * 1024 * 1024 || !PNG_HEADER.every((byte, index) => data[index] === byte)) {
    return ctx.notice("Choose a PNG image under 4 MB.");
  }
  const identity = `demo_pic_${sha256(data).slice(0, 16)}`;
  ctx.demoPictures[identity] = `data:image/png;base64,${base64Encode(data)}`;
  ctx.libraryEntries[value.id]!.icon = identity;
  return ctx.libraryMessage();
}

/** Exports the NAM data. */
export function exportNamData(ctx: DemoContext, identity: string): [string, Uint8Array] | null {
  const entry = ctx.libraryEntries[identity];
  const data = ctx.namBytes[identity];
  if (!entry || !data) return null;
  return [`${basename(String(entry.name || "demo"))}.nam`, data];
}

/** Implements the `adoptToneCapture` helper in the demo library module. */
export function adoptToneCapture(
  ctx: DemoContext,
  identity: string,
  data: Uint8Array,
  source: { name?: unknown; irName?: unknown; gear?: unknown; source?: unknown; added?: unknown },
): void {
  ctx.namBytes[identity] = data;
  const name = typeof source.name === "string" && source.name ? source.name : "TONE3000 capture";
  ctx.libraryEntries[identity] = {
    name,
    irName: typeof source.irName === "string" && source.irName ? source.irName : name.slice(0, 20),
    gear: typeof source.gear === "string" && source.gear ? source.gear : "amp",
    source: typeof source.source === "string" && source.source ? source.source : "file",
    added: typeof source.added === "string" ? source.added : undefined,
    irSlots: [],
    versionSlots: {},
    versions: {},
    defaultVersion: "original",
    slotState: "unverified",
    rememberedSlots: [],
    pendingSlots: [],
    canTrain: false,
  };
  attachSideSlots(ctx);
  ctx.push(...ctx.libraryMessage());
}
