// Readiness for the pinned Floor tool: its checkout/contract, the firmware developer file, HX Edit's
// resources and the Python USB packages. Reading the Floor has the narrower tool+USB requirement.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

import type { FloorLookSettings, FloorReadiness } from "../../../domain/backend/live/floor/types";
import { RESOURCE_MARKERS } from "../paths";

export interface FloorReadinessOptions {
  settings: FloorLookSettings;
  env: Record<string, string | undefined>;
  resources?: string;
  toolRoots?: string[];
  python: boolean;
  usb: boolean;
  homeDir?: string;
}

const LIVE_MISSING =
  'the small ".live.json" file the firmware builder gave you with your firmware (its "Developer file (.live.json)")';

/** Checks whether the value is a file. */
function isFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

/** Checks whether the value is a folder. */
function isFolder(folder: string): boolean {
  try {
    return statSync(folder).isDirectory();
  } catch {
    return false;
  }
}

/** Implements the `contractAt` helper in the floor readiness module. */
function contractAt(root: string): number {
  try {
    const text = readFileSync(join(root, "helix-floor", "floor", "store_input.py"), "utf8");
    const found = /^CONTRACT = (\d+)/m.exec(text);
    return found ? Number(found[1]) : text.includes("nam_set") ? 1 : 0;
  } catch {
    return 0;
  }
}

/** Implements the `toolRoot` helper in the floor readiness module. */
function toolRoot(options: FloorReadinessOptions): string | null {
  const candidates = [options.settings.floorTools, options.env.HX_UNBOUND_FLOOR, ...(options.toolRoots ?? [])];
  for (const candidate of candidates) {
    if (typeof candidate !== "string" || !candidate) continue;
    const root = resolve(candidate);
    if (isFile(join(root, "helix-floor", "floor", "auto", "floor_look.py"))) return root;
  }
  return null;
}

/** Implements the `liveJson` helper in the floor readiness module. */
function liveJson(
  settings: FloorLookSettings,
  env: Record<string, string | undefined>,
  root: string | null,
): string | null {
  const candidates = [settings.floorLiveJson, env.HX_LIVE_JSON];
  if (root) candidates.push(join(root, "helix-floor", "floor", "auto", "live.json"));
  for (const candidate of candidates) {
    if (typeof candidate === "string" && isFile(candidate)) return resolve(candidate);
  }
  const downloads = join(env.HOME || env.USERPROFILE || homedir(), "Downloads");
  try {
    const found = readdirSync(downloads)
      .filter((name) => name.endsWith(".live.json"))
      .sort((left, right) => statSync(join(downloads, right)).mtimeMs - statSync(join(downloads, left)).mtimeMs);
    return found.length ? join(downloads, found[0]!) : null;
  } catch {
    return null;
  }
}

/** Implements the `floorReadiness` helper in the floor readiness module. */
export function floorReadiness(options: FloorReadinessOptions): FloorReadiness {
  const root = toolRoot(options);
  const contract = root ? contractAt(root) : 0;
  const tools = root !== null && contract >= 2 && options.python;
  const live = liveJson(options.settings, options.env, root);
  const res = options.resources;
  const hxEditRes =
    typeof res === "string" && res.length > 0 && RESOURCE_MARKERS.every((marker) => isFile(join(res, marker)));
  const missing: string[] = [];
  if (!root) {
    missing.push(
      "the Floor tools (the bundled hx-unbound-floor checkout is missing: update the submodule with git submodule update --init)",
    );
  } else if (contract < 2) {
    missing.push(
      "newer Floor tools (the hx-unbound-floor checkout is older than this editor: run git submodule update --init)",
    );
  }
  if (!live) missing.push(LIVE_MISSING);
  if (!hxEditRes) missing.push("Line 6 HX Edit 3.82");
  if (!options.python) missing.push("the app's Python runtime");
  if (!options.usb) missing.push("the USB packages (pyusb and libusb-package)");
  return {
    ready: missing.length === 0,
    canRead: tools && options.usb,
    missing,
    tools,
    toolRoot: root,
    contract,
    python: options.python,
    liveJson: live,
    hxEditRes,
    usb: options.usb,
  };
}

/** Implements the `floorToolScript` helper in the floor readiness module. */
export function floorToolScript(readiness: FloorReadiness): string | null {
  return readiness.toolRoot ? join(readiness.toolRoot, "helix-floor", "floor", "auto", "floor_look.py") : null;
}

export { isFolder };
