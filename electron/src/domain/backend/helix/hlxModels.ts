// HX Edit model metadata used by the .hlx converter: parameter ranges and kinds, firmware symbols and categories.

import { isRecord } from "./wireMsgpack";

export const MODEL_FILES = [
  "amp.models",
  "cab.models",
  "cabmicirs.models",
  "cabmicirswithpan.models",
  "compressor.models",
  "delay.models",
  "distortion.models",
  "eq.models",
  "filter.models",
  "fixed.models",
  "gate.models",
  "io.models",
  "modulation.models",
  "pitch-synth.models",
  "preamp.models",
  "reverb.models",
  "sendreturn.models",
  "volumepan.models",
  "wah.models",
] as const;

export class CatalogError extends Error {
  /** Initializes the CatalogError instance and its dependencies. */
  constructor(message: string) {
    super(message);
    this.name = "CatalogError";
  }
}

export type ParamKind = "bool" | "int" | "float";

export class Param {
  readonly default: number;

  /** Initializes the Param instance and its dependencies. */
  constructor(
    readonly id: string,
    readonly name: string,
    readonly kind: ParamKind,
    readonly minimum: number,
    readonly maximum: number,
    defaultValue: number,
  ) {
    this.default = defaultValue;
  }

  /** Implements the `accepts` helper in the HLX models module. */
  accepts(value: number): boolean {
    return Number.isFinite(value) && this.minimum <= value && value <= this.maximum;
  }
}

export class Model {
  readonly byId = new Map<string, Param>();

  /** Initializes the Model instance and its dependencies. */
  constructor(
    readonly id: string,
    readonly name: string,
    readonly params: readonly Param[],
  ) {
    for (const param of params) {
      if (!this.byId.has(param.id)) this.byId.set(param.id, param);
    }
  }
}

export class SymbolInfo {
  /** Initializes the SymbolInfo instance and its dependencies. */
  constructor(
    readonly number: number,
    readonly symbol: string,
    readonly parameters: readonly string[],
    readonly model: string | null,
  ) {}
}

export interface CatalogSources {
  readonly [fileName: string]: string | undefined;
}

/** Returns the error text. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Implements the `f32` helper in the HLX models module. */
function f32(value: number): number | null {
  const rounded = Math.fround(value);
  if (Number.isFinite(value) && !Number.isFinite(rounded)) return null;
  return rounded;
}

/** Implements the `numberOrNull` helper in the HLX models module. */
function numberOrNull(value: unknown): number | null {
  if (typeof value === "boolean") return value ? 1.0 : 0.0;
  if (typeof value !== "number") return null;
  return f32(value);
}

/** Parses the JSON. */
function parseJson(sources: CatalogSources, name: string): unknown {
  const text = sources[name];
  if (text === undefined) throw new CatalogError(`could not read ${name}: no such file`);
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new CatalogError(`could not read ${name}: ${errorText(error)}`);
  }
}

/** Parses the param. */
function parseParam(raw: unknown): Param | null {
  if (!isRecord(raw)) return null;
  const id = raw["symbolicID"];
  if (typeof id !== "string" || id === "") return null;
  const code = numberOrNull(raw["valueType"]);
  if (code === null || !Number.isInteger(code) || code < 0 || code > 3) return null;
  let low = 0.0;
  let high = 1.0;
  let fallback = 0.0;
  if (code !== 3) {
    const parsed = [numberOrNull(raw["min"]), numberOrNull(raw["max"]), numberOrNull(raw["default"])];
    if (parsed.some((value) => value === null)) return null;
    [low, high, fallback] = parsed as [number, number, number];
  }
  const kind: ParamKind = code === 0 ? "int" : code === 2 ? "bool" : "float";
  const name = raw["name"] ? String(raw["name"]) : id;
  return new Param(id, name, kind, low, high, fallback);
}

/** Parses the model. */
function parseModel(raw: unknown): Model | null {
  if (!isRecord(raw)) return null;
  const id = raw["symbolicID"];
  if (typeof id !== "string" || id === "") return null;
  const params = parseParams(raw["params"]);
  const name = raw["name"] ? String(raw["name"]) : "";
  return new Model(id, name, params);
}

/** Parses the params. */
function parseParams(raw: unknown): Param[] {
  if (!Array.isArray(raw)) return [];
  const params: Param[] = [];
  for (const item of raw) {
    const param = parseParam(item);
    if (param) params.push(param);
  }
  return params;
}

export class Catalog {
  readonly models = new Map<string, Model>();
  readonly symbols: readonly SymbolInfo[];
  private readonly categories = new Map<string, string>();

  /** Initializes the Catalog instance and its dependencies. */
  constructor(sources: CatalogSources) {
    for (const fileName of MODEL_FILES) {
      if (sources[fileName] === undefined) continue;
      this.addModels(parseJson(sources, fileName));
    }
    this.readCategories(parseJson(sources, "HX_ModelCatalog.json"));
    this.symbols = this.readSymbols(parseJson(sources, "Helix.sym"));
  }

  /** Adds the models. */
  private addModels(raw: unknown): void {
    if (!Array.isArray(raw)) return;
    for (const item of raw) {
      const model = parseModel(item);
      if (model) this.models.set(model.id, model);
    }
  }

  /** Reads the categories. */
  private readCategories(raw: unknown): void {
    if (!isRecord(raw) || !Array.isArray(raw["categories"])) {
      throw new CatalogError("HX_ModelCatalog.json has no categories");
    }
    for (const category of raw["categories"]) this.addCategory(category);
  }

  /** Adds the category. */
  private addCategory(raw: unknown): void {
    if (!isRecord(raw) || typeof raw["name"] !== "string") return;
    for (const modelId of categoryIds(raw)) {
      if (typeof modelId === "string" && modelId && !this.categories.has(modelId)) {
        this.categories.set(modelId, raw["name"]);
      }
    }
  }

  /** Reads the symbols. */
  private readSymbols(raw: unknown): SymbolInfo[] {
    if (!Array.isArray(raw) || raw.length === 0) throw new CatalogError("Helix.sym has no symbols");
    const symbols: SymbolInfo[] = [];
    raw.forEach((item, number) => {
      if (!isRecord(item) || typeof item["symbol"] !== "string" || item["symbol"] === "") {
        throw new CatalogError(`symbol ${number} in Helix.sym has no name`);
      }
      const name = item["symbol"];
      const model = this.modelForSymbol(name);
      const parameters = Array.isArray(item["parameters"]) ? item["parameters"].map((value) => String(value)) : [];
      symbols.push(new SymbolInfo(number, name, parameters, model));
    });
    return symbols;
  }

  /** Implements the `modelForSymbol` helper in the HLX models module. */
  private modelForSymbol(name: string): string | null {
    const candidates = [
      name,
      name.endsWith("Mono") ? name.slice(0, -4) : null,
      name.endsWith("Stereo") ? name.slice(0, -6) : null,
    ];
    for (const candidate of candidates) {
      if (candidate && this.models.has(candidate)) return candidate;
    }
    return null;
  }

  /** Implements the `symbol` helper in the HLX models module. */
  symbol(number: number): SymbolInfo | null {
    if (typeof number !== "number" || !Number.isInteger(number)) return null;
    if (number < 0 || number >= this.symbols.length) return null;
    return this.symbols[number] ?? null;
  }

  /** Implements the `modelForNumber` helper in the HLX models module. */
  modelForNumber(number: number): Model | null {
    const symbol = this.symbol(number);
    return symbol?.model ? (this.models.get(symbol.model) ?? null) : null;
  }

  /** Implements the `param` helper in the HLX models module. */
  param(modelNumber: number, index: number): Param | null {
    const symbol = this.symbol(modelNumber);
    if (!symbol || index < 0 || index >= symbol.parameters.length || !symbol.model) return null;
    const model = this.models.get(symbol.model);
    const name = symbol.parameters[index];
    return model && name !== undefined ? (model.byId.get(name) ?? null) : null;
  }

  /** Implements the `defaultOf` helper in the HLX models module. */
  defaultOf(modelNumber: number, name: string): number {
    const model = this.modelForNumber(modelNumber);
    return model?.byId.get(name)?.default ?? 0.0;
  }

  /** Implements the `resolve` operation. */
  resolve(name: string, node: Readonly<Record<string, unknown>>): SymbolInfo | null {
    const candidates = this.symbols.filter((symbol) => symbol.symbol === name || symbol.model === name);
    if (candidates.length === 0) return null;
    if (candidates.length === 1) return candidates[0] ?? null;
    const stereo = node["@stereo"];
    const wantsStereo = typeof stereo === "boolean" ? stereo : false;
    if (candidates.some((symbol) => symbol.symbol.endsWith("Stereo"))) {
      const exact = candidates.find((symbol) => symbol.symbol.endsWith("Stereo") === wantsStereo);
      if (exact) return exact;
    }
    return candidates.reduce((best, symbol) => (compareCandidates(symbol, best, node) < 0 ? symbol : best));
  }

  /** Implements the `categoryOf` helper in the HLX models module. */
  categoryOf(modelId: string): string {
    return this.categories.get(modelId) ?? "";
  }

  /** Implements the `typeTag` helper in the HLX models module. */
  typeTag(modelNumber: number, hasCab: boolean): number | null {
    const model = this.modelForNumber(modelNumber);
    if (!model) return null;
    if (model.name === "3 Note Generator") return 23;
    if (model.name.startsWith("Send")) return 25;
    const category = this.categoryOf(model.id);
    if (category === "Amp" || category === "Preamp") return hasCab ? 18 : 17;
    if (category === "Cab") return hasCab ? 16 : 15;
    const special: Record<string, number> = {
      Delay: 8,
      Reverb: 8,
      "Send/Return": 9,
      Looper: 22,
      Split: 0,
      Merge: 0,
    };
    return special[category] ?? 1;
  }

  /** Implements the `valueCount2` helper in the HLX models module. */
  valueCount2(modelNumber: number, count: number): number | null {
    const model = this.modelForNumber(modelNumber);
    if (!model) return null;
    if (model.name.startsWith("Send")) return count;
    const category = this.categoryOf(model.id);
    const short = ["Cab", "Delay", "Reverb", "Send/Return"].includes(category);
    return count - (short ? 1 : 0);
  }
}

/** Implements the `categoryIds` helper in the HLX models module. */
function categoryIds(category: Record<string, unknown>): unknown[] {
  const ids = collectionIds(category["models"]);
  const shelves = category["subcategories"];
  if (!Array.isArray(shelves)) return ids;
  for (const shelf of shelves) {
    if (isRecord(shelf)) ids.push(...collectionIds(shelf["models"]));
  }
  return ids;
}

/** Implements the `collectionIds` helper in the HLX models module. */
function collectionIds(entries: unknown): unknown[] {
  if (!Array.isArray(entries)) return [];
  const ids: unknown[] = [];
  for (const entry of entries) if (isRecord(entry)) ids.push(entry["id"]);
  return ids;
}

/** Implements the `rank` helper in the HLX models module. */
function rank(symbol: SymbolInfo, node: Readonly<Record<string, unknown>>): [number, number, number] {
  const hits = symbol.parameters.filter((name) => Object.prototype.hasOwnProperty.call(node, name)).length;
  return [-hits, symbol.parameters.length - hits, symbol.number];
}

/** Compares the candidates. */
function compareCandidates(left: SymbolInfo, right: SymbolInfo, node: Readonly<Record<string, unknown>>): number {
  const a = rank(left, node);
  const b = rank(right, node);
  for (let index = 0; index < a.length; index++) {
    const diff = (a[index] ?? 0) - (b[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}
