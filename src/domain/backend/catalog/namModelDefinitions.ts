// The model tables derived from HelixModelDefs.bin: DSP loads, block types, IR-slot parameters and
// the picture-render table (HELIXModelDefs / icons.json). Inputs are decoded msgpack/JSON values.

import { isRecord, recordNumber, recordText, recordValue, type UnknownRecord } from "./catalogRecord";

export const BLOCK_TYPES: Readonly<Record<number, number>> = { 1: 1, 13: 1, 2: 2, 19: 2, 16: 5, 15: 6 };

export interface ModelLoadFigures {
  load: number | null;
  loadStereo: number | null;
}

/** Implements the `modelParams` helper in the NAM model definitions module. */
function modelParams(model: UnknownRecord): UnknownRecord[] {
  const params = recordValue(model, "params");
  return Array.isArray(params) ? params.filter(isRecord) : [];
}

/** Implements the `figure` helper in the NAM model definitions module. */
function figure(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

/** {symbol: (mono load, stereo load)} from decoded definitions. */
export function modelLoadFigures(definitions: unknown): Record<string, ModelLoadFigures> {
  const loads: Record<string, ModelLoadFigures> = {};
  if (!Array.isArray(definitions)) return loads;
  for (const model of definitions) {
    if (!isRecord(model)) continue;
    const symbol = recordText(model, "symbolicID");
    if (!symbol) continue;
    loads[symbol] = {
      load: figure(recordNumber(model, "load")),
      loadStereo: figure(recordNumber(model, "load_stereo")),
    };
  }
  return loads;
}

/** {symbol: DSP load} as nam_catalog.model_loads: mono load, else the stereo-only model's stereo figure. */
export function modelLoads(definitions: unknown): Record<string, number> {
  const loads: Record<string, number> = {};
  for (const [symbol, { load, loadStereo }] of Object.entries(modelLoadFigures(definitions))) {
    const value = load ?? loadStereo;
    if (value !== null) loads[symbol] = value;
  }
  return loads;
}

/** {symbol: load_stereo} for the models HX Edit gives a stereo figure (focus_view.model_stereo_loads). */
export function modelStereoLoads(definitions: unknown): Record<string, number> {
  const loads: Record<string, number> = {};
  for (const [symbol, { loadStereo }] of Object.entries(modelLoadFigures(definitions))) {
    if (loadStereo !== null) loads[symbol] = loadStereo;
  }
  return loads;
}

/** {symbol: @type} for a one-block favorite of each model (nam_catalog.model_types). */
export function modelTypes(definitions: unknown): Record<string, number> {
  const types: Record<string, number> = {};
  if (!Array.isArray(definitions)) return types;
  for (const model of definitions) {
    if (!isRecord(model)) continue;
    const symbol = recordText(model, "symbolicID");
    if (!symbol) continue;
    const category = recordValue(model, "category");
    if (typeof category !== "number" || !Number.isInteger(category) || category === 0) continue;
    const trails = modelParams(model).some((param) => recordText(param, "symbolicID") === "@trails");
    types[symbol] = BLOCK_TYPES[category] ?? (trails ? 7 : 0);
  }
  return types;
}

/** {symbol: [IR-slot parameter ids]} (nam_catalog.ir_parameters); conflicting duplicates throw. */
export function irParameters(definitions: unknown): Record<string, string[]> {
  const catalog: Record<string, string[]> = {};
  if (!Array.isArray(definitions)) return catalog;
  for (const model of definitions) {
    if (!isRecord(model)) continue;
    const symbol = recordText(model, "symbolicID");
    if (!symbol) continue;
    const params = modelParams(model)
      .filter((param) => recordText(param, "displayType") === "ir_select")
      .map((param) => recordText(param, "symbolicID") ?? "");
    const previous = catalog[symbol];
    if (previous === undefined) catalog[symbol] = params;
    else if (previous.join("\0") !== params.join("\0")) throw new Error(`Conflicting IR parameters for ${symbol}.`);
  }
  return catalog;
}

export interface ModelRenderEntry {
  render?: string;
  full?: string;
}

/** HX Edit's icons.json: picture file name -> its render and full-size render file names. */
export function modelRenderEntries(icons: unknown): Record<string, ModelRenderEntry> {
  const source = isRecord(icons) && isRecord(icons.icons) ? icons.icons : {};
  const entries: Record<string, ModelRenderEntry> = {};
  for (const [name, entry] of Object.entries(source)) {
    if (!isRecord(entry)) continue;
    const value: ModelRenderEntry = {};
    if (typeof entry.render === "string") value.render = entry.render;
    if (typeof entry.full === "string") value.full = entry.full;
    entries[name] = value;
  }
  return entries;
}

/** nam_catalog.model_renders: picture file name -> render id. */
export function modelRenders(icons: unknown): Record<string, string> {
  const renders: Record<string, string> = {};
  for (const [name, entry] of Object.entries(modelRenderEntries(icons))) {
    if (entry.render !== undefined) renders[name] = entry.render;
  }
  return renders;
}
