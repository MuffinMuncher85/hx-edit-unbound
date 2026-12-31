// Builds the model-picture folder the Floor tool reads: real-gear renders first, then the 3D set, copied only
// when their size or time changed (floor_send.models_folder).

import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";

export interface FloorModelFolderOptions {
  rendererRoot: string;
  realGear?: string | null;
  full?: string | null;
  dataFolder: string;
}

interface ModelIcon {
  render?: unknown;
  full?: unknown;
}

/** Checks whether two values refer to the same file. */
function sameFile(source: string, target: string): boolean {
  try {
    const from = statSync(source);
    const to = statSync(target);
    return to.size === from.size && to.mtimeMs >= from.mtimeMs;
  } catch {
    return false;
  }
}

/** Copies the if changed. */
function copyIfChanged(source: string, target: string): boolean {
  if (sameFile(source, target)) return true;
  try {
    copyFileSync(source, target);
    return true;
  } catch {
    return false;
  }
}

/** Builds the model folder. */
export function buildModelFolder(options: FloorModelFolderOptions): string | null {
  const root = join(options.rendererRoot, "static", "img", "helix_model_icons");
  let icons: Record<string, ModelIcon>;
  try {
    const parsed = JSON.parse(readFileSync(join(root, "icons.json"), "utf8")) as { icons?: unknown };
    if (!parsed.icons || typeof parsed.icons !== "object") return null;
    icons = parsed.icons as Record<string, ModelIcon>;
  } catch {
    return null;
  }
  const variant = options.realGear ? basename(options.realGear) : "3d";
  const target = join(options.dataFolder, "floor-art", `models-${variant}`);
  mkdirSync(target, { recursive: true });
  const stock = join(root, "hxedit");
  for (const [name, entry] of Object.entries(icons)) {
    const candidates: string[] = [];
    if (options.realGear && typeof entry.render === "string") {
      candidates.push(join(options.realGear, `${entry.render}.png`));
    }
    if (options.full && typeof entry.full === "string") {
      candidates.push(join(options.full, basename(entry.full)));
    }
    candidates.push(join(stock, name));
    const source = candidates.find((candidate) => existsSync(candidate));
    if (!source) continue;
    copyIfChanged(source, join(target, name));
  }
  return target;
}

/** Implements the `modelFolderFor` helper in the floor model folder module. */
export function modelFolderFor(dataFolder: string, realGear?: string | null): string {
  const variant = realGear ? basename(realGear) : "3d";
  return join(dataFolder, "floor-art", `models-${variant}`);
}
