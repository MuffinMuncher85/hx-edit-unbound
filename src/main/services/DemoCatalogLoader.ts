// Builds the offline demo's catalog from HX Edit 3.82's res files and the renderer's own picture folders. The pure
// focusCatalog, model-load and NUL-cleaning helpers do the shaping; this host module only reads files and scans folders.

import fs from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  chosenGearArt,
  focusCatalog,
  isRecord,
  loadMessagePack,
  modelLoads,
  modelStereoLoads,
  pictureUrl,
  SMALL_SCENE,
  type FocusHost,
  type FocusCatalog,
} from "../../domain/backend/catalog";
import { parseIconRules, pickerGroups, type IconRules } from "../../domain/backend/library";
import { localizeAssetUrls } from "../../domain/backend";
import type { DemoSessionOptions, SessionCatalog } from "../../domain/backend";
import type { UnknownRecord } from "../../domain/backend/catalog";

const CAPTURE_TABS: Readonly<Record<string, readonly string[]>> = {
  Amp: ["NAM Amp", "NAM Amp + cab"],
  Preamp: ["NAM Amp"],
  Cab: ["NAM Cab"],
  Distortion: ["NAM Pedal"],
  Dynamics: ["NAM Pedal"],
};
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SCENE_ID = /^[a-z0-9_]{1,40}$/;

export interface DemoCatalogInput {
  /** HX Edit 3.82's res folder. */
  resources: string;
  /** The renderer source assets (src/renderer in a checkout, the unpacked app copy when packaged). */
  rendererRoot: string;
  /** The backend folder, for an optional art pack beside it. */
  backendRoot?: string;
  settings?: unknown;
  env?: NodeJS.ProcessEnv;
}

export interface LoadedDemoCatalog {
  catalog: SessionCatalog;
  options: DemoSessionOptions;
  folders: Partial<Record<FocusHost, string>>;
}

async function readJson(file: string): Promise<unknown> {
  return JSON.parse(await fs.readFile(file, "utf8")) as unknown;
}

async function readJsonOptional(file: string): Promise<unknown> {
  try {
    return await readJson(file);
  } catch {
    return null;
  }
}

async function listFiles(folder: string | undefined): Promise<string[]> {
  if (!folder) return [];
  try {
    const entries = await fs.readdir(folder, { withFileTypes: true });
    return entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
  } catch {
    return [];
  }
}

async function isDirectory(folder: string): Promise<boolean> {
  try {
    return (await fs.stat(folder)).isDirectory();
  } catch {
    return false;
  }
}

async function firstDirectory(candidates: readonly unknown[]): Promise<string | null> {
  for (const candidate of candidates) {
    if (typeof candidate !== "string" || !candidate) continue;
    if (await isDirectory(candidate)) return candidate;
  }
  return null;
}

function focusArt(settings: unknown, env: NodeJS.ProcessEnv): UnknownRecord {
  const record = isRecord(settings) ? settings : {};
  const fromSettings = isRecord(record.focusArt) ? record.focusArt : {};
  const named = parseNamedFocusArt(env.HX_EDIT_FOCUS_ART);
  return { ...fromSettings, ...named };
}

function parseNamedFocusArt(value: string | undefined): UnknownRecord {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

interface ArtCandidates {
  folder: Partial<Record<FocusHost, string>>;
  focus: UnknownRecord;
  gearArt: string | null;
}

async function chooseArtFolders(input: DemoCatalogInput, images: string, focus: string): Promise<ArtCandidates> {
  const env = input.env ?? {};
  const art = focusArt(input.settings, env);
  const pack = input.backendRoot ? path.join(input.backendRoot, "art") : "";
  const local = path.join(env.LOCALAPPDATA || env.HOME || os.homedir(), "HX Edit NAM", "art");
  const gearArt = chosenGearArt(input.settings ?? {}, env)?.folder ?? null;
  const candidateGroups: [FocusHost, unknown[]][] = [
    ["app", [input.rendererRoot]],
    ["models", [path.join(images, "helix_model_icons", "hxedit")]],
    ["captures", [path.join(images, "nam_capture_icons")]],
    ["scenes", [path.join(focus, "backgrounds")]],
    ["realgear", [gearArt]],
    [
      "full",
      [art.models, path.join(images, "helix_model_icons", "full"), pack && path.join(pack, "helix-gear-art", "full")],
    ],
    [
      "capturesfull",
      [
        art.captures,
        gearArt,
        pack && path.join(pack, "nam-gear-art", "full"),
        path.join(local, "nam-gear-art", "full"),
      ],
    ],
    ["plates", [art.scenes, path.join(focus, "plates"), pack && path.join(pack, "focus-backgrounds", "sources")]],
  ];
  const folder: Partial<Record<FocusHost, string>> = {};
  for (const [host, candidates] of candidateGroups) {
    const found = await firstDirectory(candidates);
    if (found) folder[host] = found;
  }
  return { folder, focus: art, gearArt };
}

function sceneBase(entry: UnknownRecord): UnknownRecord | null {
  const background = typeof entry.background === "string" ? entry.background : "";
  const id = path.basename(background, path.extname(background));
  if (!SCENE_ID.test(id)) return null;
  return {
    id,
    name: String(entry.name || id),
    pictures: [pictureUrl("scenes", `${id}.png`)],
    ...SMALL_SCENE,
    focus: [...SMALL_SCENE.focus],
  };
}

async function pngSize(file: string): Promise<{ width: number; height: number } | null> {
  let handle: FileHandle | undefined;
  try {
    handle = await fs.open(file, "r");
    const buffer = Buffer.alloc(24);
    const { bytesRead } = await handle.read(buffer, 0, 24, 0);
    if (bytesRead < 24 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
    const width = buffer.readUInt32BE(16);
    const height = buffer.readUInt32BE(20);
    return width && height ? { width, height } : null;
  } catch {
    return null;
  } finally {
    await handle?.close();
  }
}

async function applyPlate(
  scene: UnknownRecord,
  id: string,
  style: UnknownRecord,
  plates: string | undefined,
): Promise<void> {
  const plateName = typeof style.plate === "string" && style.plate ? style.plate : `${id}.png`;
  if (!plates) return;
  const size = await pngSize(path.join(plates, plateName));
  if (!size) return;
  const focus = Array.isArray(style.focus) && style.focus.length === 2 ? style.focus : [0.5, 0.56];
  scene.pictures = [pictureUrl("plates", plateName), ...(scene.pictures as string[])];
  scene.w = size.width;
  scene.h = size.height;
  scene.focus = focus;
  scene.zoom = Number(style.zoom ?? 1.0);
  scene.gain = Number(style.gain ?? 1.0);
  scene.small = { ...SMALL_SCENE, focus: [...SMALL_SCENE.focus], picture: pictureUrl("scenes", `${id}.png`) };
}

async function buildScenes(
  focus: string,
  folders: Partial<Record<FocusHost, string>>,
): Promise<Record<string, UnknownRecord>> {
  const manifest = await readJsonOptional(path.join(focus, "focus_backgrounds.json"));
  const plateStyles = await readJsonOptional(path.join(focus, "styles.json"));
  const entries = isRecord(manifest) && Array.isArray(manifest.styles) ? manifest.styles : [];
  const styles = isRecord(plateStyles) ? plateStyles : {};
  const scenes: Record<string, UnknownRecord> = {};
  for (const entry of entries) {
    if (!isRecord(entry)) continue;
    const scene = sceneBase(entry);
    if (!scene) continue;
    const id = String(scene.id);
    if (
      !(await isDirectory(path.join(focus, "backgrounds"))) ||
      !(await pngSize(path.join(focus, "backgrounds", `${id}.png`)))
    )
      continue;
    await applyPlate(scene, id, isRecord(styles[id]) ? styles[id] : {}, folders.plates);
    scenes[id] = scene;
  }
  return scenes;
}

function captureIconIds(manifest: unknown): string[] {
  if (!isRecord(manifest) || !Array.isArray(manifest.icons)) return [];
  return manifest.icons
    .filter((icon): icon is UnknownRecord => isRecord(icon) && typeof icon.id === "string")
    .map((icon) => String(icon.id));
}

function captureRules(manifest: unknown): IconRules | undefined {
  if (!isRecord(manifest) || !Array.isArray(manifest.icons)) return undefined;
  try {
    return parseIconRules(manifest);
  } catch {
    return undefined;
  }
}

function formatNames(spec: unknown): string[] {
  const format = isRecord(spec) && Array.isArray(spec.format) ? spec.format : [];
  return format.map((name) => String(name));
}

function routeNames(controls: unknown): { inputs: string[]; outputs: string[]; ledColors: string[] } {
  const source = isRecord(controls) ? controls : {};
  return {
    inputs: formatNames(source.input_type),
    outputs: formatNames(source.output_type),
    ledColors: formatNames(source.footswitchLED),
  };
}

function iconsOf(value: unknown): unknown {
  return isRecord(value) ? value : {};
}

async function modelAssets(
  folders: Partial<Record<FocusHost, string>>,
  rendererRoot: string,
): Promise<{
  renders: unknown;
  modelPictures: ReadonlySet<string>;
  fullPictures: ReadonlySet<string>;
  realGearPictures: ReadonlySet<string>;
}> {
  const renders = await readJsonOptional(path.join(rendererRoot, "images", "helix_model_icons", "icons.json"));
  return {
    renders: iconsOf(renders),
    modelPictures: new Set(await listFiles(folders.models)),
    fullPictures: new Set(await listFiles(folders.full)),
    realGearPictures: new Set(await listFiles(folders.realgear)),
  };
}

function assembleCatalog(focus: FocusCatalog, definitions: unknown, controls: unknown): SessionCatalog {
  const catalog = {
    ...focus,
    loads: modelLoads(definitions),
    loadsStereo: modelStereoLoads(definitions),
    ...routeNames(controls),
    captureTabs: Object.fromEntries(Object.entries(CAPTURE_TABS).map(([key, value]) => [key, [...value]])),
  } as unknown as SessionCatalog;
  return localizeAssetUrls(catalog) as SessionCatalog;
}

async function readCatalogResources(resources: string): Promise<{
  definitions: unknown;
  tree: unknown;
  controls: unknown;
}> {
  const definitions = loadMessagePack(await fs.readFile(path.join(resources, "HelixModelDefs.bin")), {
    cleanStrings: true,
  });
  const tree = loadMessagePack(await fs.readFile(path.join(resources, "HX_ModelCatalog.bin")), { cleanStrings: true });
  const controls = await readJson(path.join(resources, "HelixControls.json"));
  return { definitions, tree, controls };
}

function sessionOptions(captureManifest: unknown): DemoSessionOptions {
  const rules = captureRules(captureManifest);
  return {
    settings: {},
    pictures: {},
    ...(rules ? { iconRules: rules, pickerGroups: pickerGroups(rules) } : {}),
  };
}

/** The catalog, session options and asset folders the TypeScript demo runs on. */
export async function loadDemoCatalog(input: DemoCatalogInput): Promise<LoadedDemoCatalog> {
  const resources = path.resolve(input.resources);
  const rendererRoot = path.resolve(input.rendererRoot);
  const images = path.join(rendererRoot, "images");
  const focus = path.join(images, "focus_backgrounds");
  const { definitions, tree, controls } = await readCatalogResources(resources);
  const art = await chooseArtFolders(input, images, focus);
  const assets = await modelAssets(art.folder, rendererRoot);
  const captureManifest = await readJsonOptional(path.join(images, "nam_capture_icons", "icons.json"));
  const scenes = await buildScenes(focus, art.folder);
  const built = focusCatalog({
    definitions,
    tree,
    controls,
    icons: assets.renders,
    settings: input.settings,
    folders: art.folder,
    modelPictures: assets.modelPictures,
    fullPictures: assets.fullPictures,
    realGearPictures: assets.realGearPictures,
    scenes,
    captureIcons: captureIconIds(captureManifest),
  });
  return {
    catalog: assembleCatalog(built, definitions, controls),
    options: sessionOptions(captureManifest),
    folders: art.folder,
  };
}
