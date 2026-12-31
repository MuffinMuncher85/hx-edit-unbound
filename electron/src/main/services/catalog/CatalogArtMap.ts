// Derives the application-owned Floor art map during import from the managed model/symbol metadata and the
// application's own bundled model pictures. The source's icon directories are never read or copied.

import { FLOOR_ART_PICTURE_SET } from "../../../domain/backend/catalog/catalogManifest";
import { isRecord } from "../../../domain/backend/catalog/catalogRecord";

const FLOOR_ART_MAP_SCHEMA_VERSION = 1;

interface FloorArtMapInputs {
  catalogSha256: string;
  symbolsSha256: string;
  iconsSha256: string;
}

export interface FloorArtMapDocument {
  schemaVersion: number;
  pictureSet: string;
  catalogProfile: string;
  pictures: string[];
  ids: Record<string, number>;
  symbols: string[];
  missing: number[];
  inputs: FloorArtMapInputs;
}

export interface BuildFloorArtMapInput {
  catalog: unknown;
  symbols: unknown;
  icons: unknown;
  inputs: FloorArtMapInputs;
  /** Whether an application-owned picture path (relative to the renderer root) exists on disk. */
  pictureExists: (relativePath: string) => boolean;
}

interface ModelImages {
  image: string | null;
  categoryImage: string | null;
}

const PICTURE_PREFIX = "static/img/helix_model_icons";

/** Collect each catalog model's own picture name and its category's picture name. */
function collectModels(node: unknown, categoryImage: string | null, out: Map<string, ModelImages>): void {
  if (!isRecord(node)) return;
  if (typeof node.id === "string") {
    out.set(node.id, {
      image: typeof node.image === "string" ? node.image : null,
      categoryImage,
    });
  }
  const children: unknown[] = [];
  for (const key of ["subcategories", "models"]) {
    const list = node[key];
    if (Array.isArray(list)) children.push(...list);
  }
  for (const child of children) collectModels(child, categoryImage, out);
}

/** Model id → picture names from HX_ModelCatalog.json's category tree. */
function modelImages(catalog: unknown): Map<string, ModelImages> {
  const out = new Map<string, ModelImages>();
  if (!isRecord(catalog) || !Array.isArray(catalog.categories)) return out;
  for (const category of catalog.categories) {
    if (!isRecord(category)) continue;
    const image = typeof category.image === "string" ? category.image : null;
    collectModels(category, image, out);
  }
  return out;
}

/** Symbols from Helix.sym, keeping the preset-id positions and leaving missing names empty. */
function symbolNames(symbols: unknown): string[] {
  if (!Array.isArray(symbols)) return [];
  return symbols.map((entry) => (isRecord(entry) && typeof entry.symbol === "string" ? entry.symbol : ""));
}

/** Picture paths disclosed by icons.json for one stock image name. */
function iconPaths(image: string, icons: unknown): string[] {
  const entry = isRecord(icons) && isRecord(icons.icons) ? icons.icons[image] : undefined;
  if (!isRecord(entry)) return [];
  const paths: string[] = [];
  for (const field of ["full", "icon128"]) {
    const value = entry[field];
    if (typeof value === "string" && value) paths.push(`${PICTURE_PREFIX}/${value}`);
  }
  return paths;
}

/** The application-owned picture for one stock image name, resolved from icons.json and the bundled folders. */
function pictureFor(image: string, icons: unknown, pictureExists: (relativePath: string) => boolean): string | null {
  const candidates = [`${PICTURE_PREFIX}/hxedit/${image}`, ...iconPaths(image, icons)];
  return candidates.find((candidate) => pictureExists(candidate)) ?? null;
}

/** A symbol's catalog model key, falling back to the Mono/Stereo base name the catalog names once. */
function modelKeyFor(symbol: string, models: ReadonlyMap<string, ModelImages>): string {
  if (!symbol || models.has(symbol)) return symbol;
  for (const suffix of ["Mono", "Stereo"]) {
    const base = symbol.endsWith(suffix) ? symbol.slice(0, -suffix.length) : "";
    if (base && models.has(base)) return base;
  }
  return symbol;
}

/** The first owned picture named by a model's own image or its catalog category image. */
function pictureForSymbol(
  entry: ModelImages | undefined,
  icons: unknown,
  pictureExists: (relativePath: string) => boolean,
): string | null {
  if (!entry) return null;
  for (const name of [entry.image, entry.categoryImage]) {
    if (!name) continue;
    const picture = pictureFor(name, icons, pictureExists);
    if (picture) return picture;
  }
  return null;
}

/** Build the generated Floor map: preset id → bundled picture index, with every map input recorded. */
export function buildFloorArtMap(input: BuildFloorArtMapInput): FloorArtMapDocument {
  const models = modelImages(input.catalog);
  const symbols = symbolNames(input.symbols);
  const pictures: string[] = [];
  const ids: Record<string, number> = {};
  const missing: number[] = [];
  for (let presetId = 0; presetId < symbols.length; presetId += 1) {
    const symbol = symbols[presetId] ?? "";
    const entry = models.get(modelKeyFor(symbol, models));
    const picture = pictureForSymbol(entry, input.icons, input.pictureExists);
    if (!picture) {
      missing.push(presetId);
      continue;
    }
    let index = pictures.indexOf(picture);
    if (index < 0) {
      index = pictures.length;
      pictures.push(picture);
    }
    ids[String(presetId)] = index;
  }
  return {
    schemaVersion: FLOOR_ART_MAP_SCHEMA_VERSION,
    pictureSet: FLOOR_ART_PICTURE_SET,
    catalogProfile: "hx-edit-3.82",
    pictures,
    ids,
    symbols,
    missing,
    inputs: input.inputs,
  };
}

/** Parse and structurally validate a generated Floor art map; null when it is not a recognised map. */
export function parseFloorArtMap(value: unknown): FloorArtMapDocument | null {
  if (!isRecord(value) || value.schemaVersion !== FLOOR_ART_MAP_SCHEMA_VERSION) return null;
  if (value.pictureSet !== FLOOR_ART_PICTURE_SET) return null;
  if (!Array.isArray(value.pictures) || !value.pictures.every((item) => typeof item === "string")) return null;
  if (!Array.isArray(value.symbols) || !value.symbols.every((item) => typeof item === "string")) return null;
  if (!Array.isArray(value.missing) || !value.missing.every((item) => typeof item === "number")) return null;
  if (!isRecord(value.ids) || !Object.values(value.ids).every((item) => typeof item === "number")) return null;
  if (!isRecord(value.inputs)) return null;
  return value as unknown as FloorArtMapDocument;
}
