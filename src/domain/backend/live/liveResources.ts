// Pure readers for the live session's resource inputs: the identify reply, Helix.sym and the model definitions.

import { isRecord } from "../catalog/catalogRecord";
import { MODEL_FILES, type CatalogSources } from "../helix/hlxModels";
import {
  NAM_ENGINE_MODEL,
  NAM_FULL_MODEL,
  NAM_ID,
  NAM_LITE14_MODEL,
  NAM_LITE16_MODEL,
  NAM_PEDAL_MODEL,
  NAM_SYMBOL,
} from "../catalog/namCatalog";
import type { ParamValue } from "../session/types";
import type { ModelDefaults, SymbolEntry } from "./liveTypes";

const decoder = new TextDecoder();

/** The HX Edit resource files the .hlx converter reads from a `res` folder. */
const LIVE_HLX_RESOURCE_FILES = [...MODEL_FILES, "HX_ModelCatalog.json", "Helix.sym"] as const;

/** Collect the .hlx catalog sources through a caller-provided resource reader. */
export function liveHlxSources(readText: (name: string) => string | undefined): CatalogSources {
  const sources: Record<string, string | undefined> = {};
  for (const name of LIVE_HLX_RESOURCE_FILES) {
    const text = readText(name);
    if (text !== undefined) sources[name] = text;
  }
  return sources;
}

/** Implements the `decoded` helper in the live resources module. */
function decoded(bytes: Uint8Array): string {
  return decoder.decode(bytes).split("\0")[0] ?? "";
}

/** MessagePack keys as the unit sent them (bytes) read as text, recursively. */
export function textKeys(value: unknown): unknown {
  if (value instanceof Map) return textKeyMap(value);
  if (Array.isArray(value)) return value.map((item) => textKeys(item));
  if (value instanceof Uint8Array) return decoded(value);
  return value;
}

/** Implements the `textKeyMap` helper in the live resources module. */
function textKeyMap(value: Map<unknown, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, item] of value) {
    const name = key instanceof Uint8Array ? decoded(key) : String(key);
    out[name] = textKeys(item);
  }
  return out;
}

/** Helix.sym as `[{symbol, parameters}]`, preserving the file's model-id positions. */
export function symbolEntries(raw: unknown): SymbolEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: SymbolEntry[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const parameters = Array.isArray(item.parameters) ? item.parameters.map((value) => String(value)) : [];
    out.push({ symbol: String(item.symbol ?? ""), parameters });
  }
  return out;
}

/** The unit's preset ids: Helix.sym with the NAM blocks its identify reply declares (0x4f). */
export function symbolTable(entries: readonly SymbolEntry[], identity?: unknown): SymbolEntry[] {
  const table = entries.map((entry) => ({ symbol: entry.symbol, parameters: [...entry.parameters] }));
  const declared = declaredModels(identity);
  const specs: readonly (readonly [number, string])[] = [
    [NAM_ID, NAM_SYMBOL],
    [NAM_PEDAL_MODEL.id, NAM_PEDAL_MODEL.symbol],
    [NAM_LITE16_MODEL.id, NAM_LITE16_MODEL.symbol],
    [NAM_LITE14_MODEL.id, NAM_LITE14_MODEL.symbol],
    [NAM_FULL_MODEL.id, NAM_FULL_MODEL.symbol],
    [NAM_ENGINE_MODEL.id, NAM_ENGINE_MODEL.symbol],
  ];
  for (const [modelId, symbol] of specs) {
    if (declared.has(modelId) && modelId < table.length) table[modelId] = { symbol, parameters: [] };
  }
  return table;
}

/** Implements the `declaredModels` helper in the live resources module. */
function declaredModels(identity: unknown): Set<number> {
  const declared = new Set<number>();
  const normalized = textKeys(identity);
  if (!isRecord(normalized) || !Array.isArray(normalized.blocks)) return declared;
  for (const block of normalized.blocks) {
    const first = Array.isArray(block) ? block[0] : undefined;
    if (typeof first === "number" && Number.isInteger(first)) declared.add(first);
  }
  return declared;
}

/** Implements the `defaultParam` helper in the live resources module. */
function defaultParam(value: unknown): ParamValue {
  if (typeof value === "number" || typeof value === "string" || typeof value === "boolean" || value === null) {
    return value;
  }
  return null;
}

/** {symbol: {parameter: default}} from HelixModelDefs.bin, including the parameters the catalog hides. */
export function modelDefaults(definitions: unknown): ModelDefaults {
  const out: ModelDefaults = {};
  if (!Array.isArray(definitions)) return out;
  for (const model of definitions) {
    const symbol = modelSymbol(model);
    if (symbol) out[symbol] = modelParams(model);
  }
  return out;
}

/** Implements the `modelSymbol` helper in the live resources module. */
function modelSymbol(model: unknown): string {
  if (!isRecord(model) || typeof model.symbolicID !== "string") return "";
  return model.symbolicID;
}

/** Implements the `modelParams` helper in the live resources module. */
function modelParams(model: Record<string, unknown>): Record<string, ParamValue> {
  const params: Record<string, ParamValue> = {};
  if (!Array.isArray(model.params)) return params;
  for (const param of model.params) {
    if (!isRecord(param) || typeof param.symbolicID !== "string" || param.symbolicID === "") continue;
    params[param.symbolicID] = defaultParam(param.default);
  }
  return params;
}
