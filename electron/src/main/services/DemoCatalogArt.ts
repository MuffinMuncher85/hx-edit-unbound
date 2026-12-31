// Chooses the demo catalog's art folders and builds scene models from the renderer's focus backgrounds.

import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";

import { isRecord, pictureUrl, SMALL_SCENE } from "../../domain/backend/catalog";
import type { FocusHost, UnknownRecord } from "../../domain/backend/catalog";
import { firstDirectory, isDirectory, listFiles, readJsonOptional } from "./DemoCatalogFiles";
import { realGearArtFolder } from "./RealGearArt";
import type { DemoCatalogInput } from "./DemoCatalogTypes";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SCENE_ID = /^[a-z0-9_]{1,40}$/;

/** Implements the `focusArt` helper in the demo catalog art module. */
function focusArt(settings: unknown, env: NodeJS.ProcessEnv): UnknownRecord {
  const record = isRecord(settings) ? settings : {};
  const fromSettings = isRecord(record.focusArt) ? record.focusArt : {};
  const named = parseNamedFocusArt(env.HX_EDIT_FOCUS_ART);
  return { ...fromSettings, ...named };
}

/** Parses the named focus art. */
function parseNamedFocusArt(value: string | undefined): UnknownRecord {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export interface ArtCandidates {
  folder: Partial<Record<FocusHost, string>>;
  focus: UnknownRecord;
  gearArt: string | null;
}

/** Returns the first candidate folder that holds every required capture picture. */
async function firstCompleteCaptureFolder(
  candidates: readonly unknown[],
  ids: readonly string[],
): Promise<string | null> {
  for (const candidate of candidates) {
    if (typeof candidate !== "string" || !candidate || !(await isDirectory(candidate))) continue;
    const files = new Set(await listFiles(candidate));
    if (ids.every((id) => files.has(`${id}.png`))) return candidate;
  }
  return null;
}

/** Builds the full-size capture picture candidates in the order the reference app searches them. */
function captureCandidateFolders(
  input: DemoCatalogInput,
  art: UnknownRecord,
  gearArt: string | null,
  pack: string,
  dataFolder: string,
  home: string,
): unknown[] {
  const look = isRecord(input.settings) && isRecord(input.settings.floorLook) ? input.settings.floorLook : {};
  return [
    art.captures,
    typeof look.gearArt === "string" ? look.gearArt : undefined,
    gearArt,
    pack && path.join(pack, "nam-gear-art", "full"),
    path.join(dataFolder, "art", "nam-gear-art", "full"),
    path.join(home, "HX Edit NAM", "art", "nam-gear-art", "full"),
  ];
}

/** Builds every art-folder candidate group and the resolved real-gear folder. */
function gearCandidateGroups(
  input: DemoCatalogInput,
  images: string,
  focus: string,
  art: UnknownRecord,
): { groups: [FocusHost, unknown[]][]; gearArt: string | null } {
  const env = input.env ?? {};
  const pack = input.backendRoot ? path.join(input.backendRoot, "art") : "";
  const home = env.LOCALAPPDATA || env.HOME || os.homedir();
  const dataFolder = input.dataFolder ?? path.join(home, "HX Edit NAM");
  const gearArt = realGearArtFolder(input.settings ?? {}, env, dataFolder);
  const captures = captureCandidateFolders(input, art, gearArt, pack, dataFolder, home);
  const groups: [FocusHost, unknown[]][] = [
    ["app", [input.rendererRoot]],
    ["models", [path.join(images, "helix_model_icons", "hxedit")]],
    ["captures", [path.join(images, "nam_capture_icons")]],
    ["scenes", [path.join(focus, "backgrounds")]],
    ["realgear", [gearArt]],
    [
      "full",
      [art.models, path.join(images, "helix_model_icons", "full"), pack && path.join(pack, "helix-gear-art", "full")],
    ],
    ["capturesfull", captures],
    ["plates", [art.scenes, path.join(focus, "plates"), pack && path.join(pack, "focus-backgrounds", "sources")]],
  ];
  return { groups, gearArt };
}

/** Chooses the art folders. */
export async function chooseArtFolders(
  input: DemoCatalogInput,
  images: string,
  focus: string,
  captureIds: readonly string[] = [],
): Promise<ArtCandidates> {
  const art = focusArt(input.settings, input.env ?? {});
  const { groups, gearArt } = gearCandidateGroups(input, images, focus, art);
  const folder: Partial<Record<FocusHost, string>> = {};
  for (const [host, candidates] of groups) {
    const found =
      host === "capturesfull"
        ? await firstCompleteCaptureFolder(candidates, captureIds)
        : await firstDirectory(candidates);
    if (found) folder[host] = found;
  }
  return { folder, focus: art, gearArt };
}

/** Implements the `sceneBase` helper in the demo catalog art module. */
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

/** Implements the `pngSize` helper in the demo catalog art module. */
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

/** Applies the plate. */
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

/** Builds the scenes. */
export async function buildScenes(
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
