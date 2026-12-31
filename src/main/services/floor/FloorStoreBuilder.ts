// Builds the store the pinned Floor tool reads from the live session's captures, the library's pictures and
// the editor's scene/model assets. The renderer Art-pack view uses the same summary for comparison.

import { createHash } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

import { gearChoice, chosenGearArt } from "../../../domain/backend/catalog/namCatalog";
import { presetLooks } from "../../../domain/backend/session/look";
import { DEFAULT_ASSIGN, assignment } from "../../../domain/backend/live/floorStore";
import type { FloorLookSettings } from "../../../domain/backend/live/floor/types";
import type { LiveHost } from "../../../domain/backend/live/liveTypes";
import type { StoreEntry } from "../../../shared/types/floorCapture";
import type { LiveLibraryService } from "../LiveLibraryService";
import { CaptureStoreWorkerAdapter } from "./CaptureStoreWorkerAdapter";
import { capabilitiesForEditor } from "./FirmwareBlockService";
import { buildModelFolder, modelFolderFor } from "./FloorModelFolder";
import { captureIds, captureSetOf, slotsOf, storeSlotsOf } from "./FloorCaptureStore";

export interface FloorAssetFolders {
  captures?: string;
  capturesfull?: string;
  scenes?: string;
  models?: string;
  realgear?: string;
  full?: string;
}

export interface FloorStoreOptions {
  host: LiveHost;
  library: LiveLibraryService;
  settings: FloorLookSettings;
  env: Record<string, string | undefined>;
  rendererRoot: string;
  dataFolder: string;
  folders: FloorAssetFolders;
  withModels?: boolean;
}

export interface FloorStoreResult {
  store: Record<string, unknown>;
  packsNow: Record<string, unknown>;
  captures: number;
  captureSetExpected: number;
  capturesReady: boolean;
  captureSet: boolean;
  gearFolder: string | null;
  modelFolder: string | null;
  sceneIds: string[];
  choice: string;
}

/** Implements the `gearFolder` helper in the floor store builder module. */
function gearFolder(options: FloorStoreOptions, choice: string): string | null {
  const chosen = chosenGearArt(options.settings, options.env);
  let folder = chosen?.folder ?? null;
  const variant = chosen?.variant ?? (choice.startsWith("real-") ? choice.slice(5) : null);
  if (folder && variant && existsSync(path.join(folder, variant))) folder = path.join(folder, variant);
  if (folder && existsSync(folder)) return folder;
  if (choice === "real-named" || choice === "real-plain") {
    const folder = path.join(options.dataFolder, "art", "real-gear", choice.slice(5));
    return existsSync(folder) && pngFiles(folder).length > 0 ? folder : null;
  }
  return null;
}

/** Implements the `scenesOf` helper in the floor store builder module. */
function scenesOf(options: FloorStoreOptions): { ids: string[]; folder: string | null } {
  const folder = options.folders.scenes ?? null;
  if (!folder) return { ids: [], folder: null };
  const ids = pngFiles(folder)
    .map((name) => name.slice(0, -4))
    .sort();
  return { ids, folder };
}

/** Implements the `storedScenes` helper in the floor store builder module. */
function storedScenes(settings: FloorLookSettings): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(presetLooks(settings))) {
    const [setlist, preset] = key.split(":").map(Number);
    if (entry.scene) out[String((setlist ?? 0) * 128 + (preset ?? 0))] = entry.scene;
  }
  return out;
}

/** Implements the `idsSha` helper in the floor store builder module. */
function idsSha(ids: readonly string[]): string {
  return createHash("sha256")
    .update([...ids].sort().join("\n"))
    .digest("hex")
    .slice(0, 12);
}

/** Implements the `pngFiles` helper in the floor store builder module. */
function pngFiles(folder: string): string[] {
  try {
    return readdirSync(folder).filter((name) => name.toLowerCase().endsWith(".png"));
  } catch {
    return [];
  }
}

interface StoreParts {
  choice: string;
  gear: string | null;
  ids: string[];
  set: Record<string, string>;
  capture: ReturnType<typeof slotsOf>;
  scenes: { ids: string[]; folder: string | null };
  assign: ReturnType<typeof assignment>;
  theme: unknown;
  mode: number;
  modelFolder: string | null;
  overlay: Record<string, unknown> | null;
}

/** Reads the current store list only when the current connection reports a store; null keeps the IR-slot path. */
function currentStoreEntries(options: FloorStoreOptions): readonly StoreEntry[] | null {
  const editor = options.host.editor;
  if (!editor) return null;
  const state = capabilitiesForEditor(editor, options.host.syncEpoch ?? "floor-store");
  if (state.status !== "current" || state.capabilities.captureStore.mode === "none") return null;
  if (!editor.librarian) return [];
  try {
    const listed = new CaptureStoreWorkerAdapter(editor.librarian).list(state.capabilities.connectionId);
    return listed.ok ? listed.value.entries : [];
  } catch {
    return [];
  }
}

/** Implements the `assignOf` helper in the floor store builder module. */
function assignOf(look: Record<string, unknown>, sceneIds: string[]) {
  const raw = look["assign"];
  const chosen = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const assign = assignment({ ...chosen, default: chosen.default ?? DEFAULT_ASSIGN.default }, sceneIds);
  const theme = look["theme"] && typeof look["theme"] === "object" ? look["theme"] : undefined;
  return { assign, theme, mode: look["mode"] === 1 && theme ? 1 : 0 };
}

/** Implements the `modelFolderOf` helper in the floor store builder module. */
function modelFolderOf(options: FloorStoreOptions, gear: string | null): string | null {
  if (options.withModels !== true) return options.folders.models ?? modelFolderFor(options.dataFolder, gear);
  return buildModelFolder({
    rendererRoot: options.rendererRoot,
    realGear: gear,
    full: options.folders.full ?? null,
    dataFolder: options.dataFolder,
  });
}

/** Implements the `overlayOf` helper in the floor store builder module. */
function overlayOf(gear: string | null): Record<string, unknown> | null {
  if (!gear) return null;
  const count = pngFiles(gear).length;
  return count > 0 ? { id: "real-gear", variant: path.basename(gear), version: "2026-12-02", count } : null;
}

/** Implements the `storeOf` helper in the floor store builder module. */
function storeOf(look: Record<string, unknown>, parts: StoreParts): Record<string, unknown> {
  const store: Record<string, unknown> = {
    format: 1,
    pictures: {
      size: typeof look["pictureSize"] === "number" ? look["pictureSize"] : 256,
      ...(parts.modelFolder ? { models_dir: parts.modelFolder } : {}),
    },
    backgrounds: {
      ...(parts.scenes.folder ? { scenes_dir: parts.scenes.folder } : {}),
      assign: { ...parts.assign, stored: storedScenes(look as FloorLookSettings) },
      mode: parts.mode,
      ...(parts.theme ? { theme: parts.theme } : {}),
      cutout: true,
    },
    nam: {
      preset_ids: [380],
      slots: parts.capture.slots,
      ...(Object.keys(parts.set).length ? { set: parts.set } : {}),
    },
    icons: { size: typeof look["iconSize"] === "number" ? look["iconSize"] : 36 },
  };
  return store;
}

/** Implements the `packsNowOf` helper in the floor store builder module. */
function packsNowOf(parts: StoreParts): Record<string, unknown> {
  const set = Object.keys(parts.set).length
    ? {
        id: "nam-gear-art",
        version: "gear-art-2026-11-22",
        count: Object.keys(parts.set).length,
        ids_sha: idsSha(parts.ids),
      }
    : null;
  return {
    gear: { base: "3d", overlay: parts.overlay },
    captures: {
      count: parts.capture.count,
      slots: parts.capture.shas,
      map: parts.capture.slots,
      ...(set ? { set } : {}),
    },
    scenes: { count: parts.scenes.ids.length, ids: parts.scenes.ids, ids_sha: idsSha(parts.scenes.ids) },
    names: parts.choice === "helix-3d" ? "helix" : "real",
    by: "hx-edit-unbound",
  };
}

/** Implements the `storePacks` helper in the floor store builder module. */
function storePacks(packsNow: Record<string, unknown>, hasSet: boolean): Record<string, unknown> {
  return {
    gear: packsNow["gear"],
    names: packsNow["names"],
    by: packsNow["by"],
    ...(hasSet ? { captures: { id: "nam-gear-art", version: "gear-art-2026-11-22" } } : {}),
  };
}

/** Builds the floor store. */
export function buildFloorStore(options: FloorStoreOptions): FloorStoreResult {
  const look = options.settings.floorLook ?? {};
  const choice = gearChoice(options.settings, options.env);
  const gear = gearFolder(options, choice);
  const ids = captureIds(options.folders.captures);
  const full = options.folders.capturesfull ?? defaultCaptureFull(options.dataFolder);
  const set = captureSetOf(full, ids);
  const storeEntries = currentStoreEntries(options);
  const capture = storeEntries ? storeSlotsOf(options, storeEntries, ids, set) : slotsOf(options, ids, set);
  const scenes = scenesOf(options);
  const backgrounds = assignOf(look, scenes.ids);
  const modelFolder = modelFolderOf(options, gear);
  const overlay = overlayOf(gear);
  const parts: StoreParts = {
    choice,
    gear,
    ids,
    set,
    capture,
    scenes,
    assign: backgrounds.assign,
    theme: backgrounds.theme,
    mode: backgrounds.mode,
    modelFolder,
    overlay,
  };
  const store = storeOf(look, parts);
  const packsNow = packsNowOf(parts);
  store["packs"] = storePacks(packsNow, Object.keys(set).length > 0);
  return floorResult(parts, store, packsNow);
}

/** Implements the `defaultCaptureFull` helper in the floor store builder module. */
function defaultCaptureFull(dataFolder: string): string | undefined {
  const folder = path.join(dataFolder, "art", "nam-gear-art", "full");
  return existsSync(folder) ? folder : undefined;
}

/** Returns the floor result. */
function floorResult(
  parts: StoreParts,
  store: Record<string, unknown>,
  packsNow: Record<string, unknown>,
): FloorStoreResult {
  return {
    store,
    packsNow,
    captures: parts.capture.count,
    captureSetExpected: parts.ids.length,
    capturesReady: parts.capture.count === 0 || Object.keys(parts.set).length === parts.ids.length,
    captureSet: Object.keys(parts.set).length > 0,
    gearFolder: parts.gear,
    modelFolder: parts.modelFolder,
    sceneIds: parts.scenes.ids,
    choice: parts.choice,
  };
}
