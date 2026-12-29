// Where the desktop app's pieces are, on a developer checkout and inside a packaged app (Contents/Resources on macOS,
// resources\ on Windows). Kept free of Electron imports so `node --test` can check it without a display.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// The Python side's own folder (nam_library.FOLDER, tone3000 data).
export const APP_DATA_FOLDER = "HX Edit NAM";
// The files HX Edit 3.82's res folder is recognised by (workbench_demo.find_resources looks for the same three).
export const RESOURCE_MARKERS = ["HelixModelDefs.bin", "HX_ModelCatalog.bin", "HelixControls.json"];

export interface PathOptions {
  packaged?: boolean;
  resourcesPath?: string;
  root?: string;
  env?: NodeJS.ProcessEnv;
}

export interface PlatformOptions {
  platform?: NodeJS.Platform;
  home?: string;
  env?: NodeJS.ProcessEnv;
}

/** Returns the default resources path. */
function defaultResourcesPath(): string {
  return (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath ?? "";
}

/** Implements the `repoRoot` helper in the paths module. */
export function repoRoot(): string {
  return path.resolve(__dirname, "..", "..", "..");
}

/**
 * The app's backend resource root: the staged sidecar/converter/Floor-tool bundle when one exists, else the
 * checkout root where sidecar/nam (with its vendored converter) and lib/hx-unbound-floor live. The renderer is separate.
 */
export function backendRoot({
  packaged = false,
  resourcesPath = defaultResourcesPath(),
  root = repoRoot(),
  env = process.env,
}: PathOptions = {}): string {
  if (env.HX_EDIT_UNBOUND_BACKEND) return path.resolve(env.HX_EDIT_UNBOUND_BACKEND);
  if (packaged) return path.join(resourcesPath, "backend");
  const bundle = path.join(root, "build", "backend");
  return fs.existsSync(path.join(bundle, "sidecar", "nam", "server.py")) ? bundle : root;
}

/**
 * The NAM sidecar's entry point: the checkout's sidecar/nam/server.py, or the copy bundled under
 * Resources/backend/sidecar/nam in the packaged app. HX_EDIT_UNBOUND_BACKEND selects a bundle in a checkout.
 */
export function namSidecarScript({
  packaged = false,
  resourcesPath = defaultResourcesPath(),
  root = repoRoot(),
  env = process.env,
}: PathOptions = {}): string {
  if (env.HX_EDIT_UNBOUND_BACKEND) {
    return path.join(path.resolve(env.HX_EDIT_UNBOUND_BACKEND), "sidecar", "nam", "server.py");
  }
  if (packaged) return path.join(resourcesPath, "backend", "sidecar", "nam", "server.py");
  return path.join(root, "sidecar", "nam", "server.py");
}

/**
 * The converter the NAM sidecar drives: vendor/helix-lt-nam/nam2ir.py under sidecar/nam in a checkout, or
 * its staged copy under Resources/backend/sidecar/nam/vendor/helix-lt-nam in the packaged app.
 */
export function namConverterScript({
  packaged = false,
  resourcesPath = defaultResourcesPath(),
  root = repoRoot(),
  env = process.env,
}: PathOptions = {}): string {
  if (env.HX_EDIT_UNBOUND_BACKEND) {
    return path.join(
      path.resolve(env.HX_EDIT_UNBOUND_BACKEND),
      "sidecar",
      "nam",
      "vendor",
      "helix-lt-nam",
      "nam2ir.py",
    );
  }
  if (packaged) {
    return path.join(resourcesPath, "backend", "sidecar", "nam", "vendor", "helix-lt-nam", "nam2ir.py");
  }
  return path.join(root, "sidecar", "nam", "vendor", "helix-lt-nam", "nam2ir.py");
}

/**
 * The renderer's files: `src/renderer` in a checkout, or the copy Electron unpacks from app.asar in a
 * packaged app. Python reads pictures and metadata from here, so the path must be a real filesystem path.
 */
export function rendererRoot({
  packaged = false,
  resourcesPath = defaultResourcesPath(),
  root = repoRoot(),
}: PathOptions = {}): string {
  if (packaged) return path.join(resourcesPath, "app.asar.unpacked", "src", "renderer");
  return path.join(root, "src", "renderer");
}

/**
 * The built React renderer: unlike rendererRoot (the source assets Python reads), this is the Vite output whose
 * workbench.html and focus_view.html Electron serves.
 */
export function rendererPageRoot({
  packaged = false,
  resourcesPath = defaultResourcesPath(),
  root = repoRoot(),
}: PathOptions = {}): string {
  return packaged ? path.join(resourcesPath, "renderer") : path.join(root, "build", "renderer");
}

/** Whether a folder is HX Edit 3.82's res folder. */
export function isResources(folder: string | null | undefined): boolean {
  return !!folder && RESOURCE_MARKERS.every((name) => fs.existsSync(path.join(folder, name)));
}

/** The folders that may be HX Edit 3.82's res folder here (workbench_demo.find_resources looks in the same places). */
export function resourceCandidates({
  env = process.env,
  platform = process.platform,
  home = os.homedir(),
}: PlatformOptions = {}): string[] {
  const candidates: string[] = [];
  /** Implements the `add` operation. */
  const add = (value: string | undefined): void => {
    if (value && !candidates.includes(value)) candidates.push(value);
  };
  add(env.HX_EDIT_UNBOUND_RESOURCES);
  if (platform === "darwin") {
    add("/Applications/Line6/HX Edit.app/Contents/Resources");
    add(path.join(home, "Applications", "Line6", "HX Edit.app", "Contents", "Resources"));
    add(path.join(home, "Applications", "HX Edit.app", "Contents", "Resources"));
  } else if (platform === "win32") {
    addProgramFiles(env, add);
  }
  const bases =
    platform === "darwin" ? [path.join(home, "Library", "Application Support"), home] : [env.LOCALAPPDATA || home];
  for (const base of bases) {
    add(path.join(base, APP_DATA_FOLDER, "res"));
    add(path.join(base, APP_DATA_FOLDER, "HX Edit", "res"));
  }
  return candidates;
}

/** Adds the program files. */
function addProgramFiles(env: NodeJS.ProcessEnv, add: (value: string | undefined) => void): void {
  for (const variable of ["ProgramFiles(x86)", "ProgramFiles"]) {
    if (env[variable]) add(path.join(env[variable] as string, "Line6", "HX Edit", "res"));
  }
}

/** A folder the player picked (HX Edit.app, its Contents, its Resources, or res itself) as the res folder, or null. */
export function normalizeResources(picked: string | null | undefined): string | null {
  if (!picked) return null;
  const candidates = [
    picked,
    path.join(picked, "Contents", "Resources"),
    path.join(picked, "Resources"),
    path.join(picked, "res"),
  ];
  return candidates.map((candidate) => path.resolve(candidate)).find((candidate) => isResources(candidate)) || null;
}

/** HX Edit 3.82's res folder: the override first (a saved choice or the environment), else the usual places. */
export function findResources({
  override = null,
  ...options
}: PathOptions & PlatformOptions & { override?: string | null } = {}): string | null {
  const normalised = normalizeResources(override);
  if (normalised) return normalised;
  return resourceCandidates(options).find(isResources) || null;
}

/** Where the app keeps the player's settings, library and TONE3000 key (the same folder the Python side uses). */
export function dataFolder({
  platform = process.platform,
  home = os.homedir(),
  env = process.env,
}: PlatformOptions = {}): string {
  const base = platform === "darwin" ? path.join(home, "Library", "Application Support") : env.LOCALAPPDATA || home;
  return path.join(base, APP_DATA_FOLDER);
}
