// Where the desktop app's pieces are, on a developer checkout and inside a packaged app (Contents/Resources on macOS,
// resources\ on Windows). Kept free of Electron imports so `node --test` can check it without a display.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

// The Python side's own folder (nam_library.FOLDER, tone3000 data).
export const APP_DATA_FOLDER = "HX Edit NAM";
// The files HX Edit 3.82's res folder is recognised by (workbench_demo.find_resources looks for the same three).
export const RESOURCE_MARKERS = ["HelixModelDefs.bin", "HX_ModelCatalog.bin", "HelixControls.json"];
// What workbench_demo.py imports beyond the standard library: msgpack (focus_view) and Pillow (nam_catalog).
const PYTHON_IMPORTS = "import msgpack, PIL";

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

export interface LocateOptions extends PlatformOptions {
  locateImpl?: (command: string, options: PlatformOptions) => string | null;
}

export interface PythonCandidate {
  command: string;
  label: string;
}

export interface PythonResolution {
  command: string | null;
  label: string | null;
  tried: string[];
}

export interface ResolvePythonOptions extends PathOptions, LocateOptions {
  run?: (command: string, args: string[]) => { status: number | null } | null;
}

function defaultResourcesPath(): string {
  return (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath ?? "";
}

export function repoRoot(): string {
  return path.resolve(__dirname, "..", "..", "..");
}

/** The bundled backend (build/backend, built by scripts/bundle-backend.py) when this checkout has one. */
export function bundledBackend(root: string = repoRoot()): string | null {
  const candidate = path.join(root, "build", "backend");
  return fs.existsSync(path.join(candidate, "src", "workbench_demo.py")) ? candidate : null;
}

/**
 * The folder that holds the Python backend: `src/` (the app's Python modules). The renderer is in
 * `src/renderer`; the Electron app passes its unpacked location to Python. In a checkout that is lib/legacy/ —
 * the sources themselves, never the copy inside build/backend.
 */
export function backendRoot({
  packaged = false,
  resourcesPath = defaultResourcesPath(),
  root = repoRoot(),
  env = process.env,
}: PathOptions = {}): string {
  if (env.HX_EDIT_UNBOUND_BACKEND) return path.resolve(env.HX_EDIT_UNBOUND_BACKEND);
  if (packaged) return path.join(resourcesPath, "backend");
  return path.join(root, "lib", "legacy");
}

export function backendSrcDir(options: PathOptions = {}): string {
  return path.join(backendRoot(options), "src");
}

export function backendScript(options: PathOptions = {}): string {
  return path.join(backendSrcDir(options), "workbench_demo.py");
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
 * The converter the NAM sidecar drives: lib/nam/nam2ir.py in a checkout, or its staged copy under
 * Resources/backend/lib/nam in the packaged app.
 */
export function namConverterScript({
  packaged = false,
  resourcesPath = defaultResourcesPath(),
  root = repoRoot(),
  env = process.env,
}: PathOptions = {}): string {
  if (env.HX_EDIT_UNBOUND_BACKEND) {
    return path.join(path.resolve(env.HX_EDIT_UNBOUND_BACKEND), "lib", "nam", "nam2ir.py");
  }
  if (packaged) return path.join(resourcesPath, "backend", "lib", "nam", "nam2ir.py");
  return path.join(root, "lib", "nam", "nam2ir.py");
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

/** A command on the PATH (or a path of its own) as an absolute path, or null when it is not there. */
export function locate(
  command: string,
  { env = process.env, platform = process.platform }: PlatformOptions = {},
): string | null {
  if (!command) return null;
  if (command.includes("/") || command.includes("\\")) return fs.existsSync(command) ? command : null;
  const search = env.PATH || env.Path || "";
  const extensions = platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""];
  for (const folder of search.split(path.delimiter)) {
    if (!folder) continue;
    const found = findInFolder(folder, command, extensions);
    if (found) return found;
  }
  return null;
}

function findInFolder(folder: string, command: string, extensions: string[]): string | null {
  for (const extension of extensions) {
    const candidate = path.join(folder, command + extension);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * The Pythons to try, in order: a bundled runtime, then a virtual environment, then the system's python3.
 */
export function pythonCandidates({
  packaged = false,
  resourcesPath = defaultResourcesPath(),
  root = repoRoot(),
  env = process.env,
  platform = process.platform,
  home = os.homedir(),
}: PathOptions & PlatformOptions = {}): PythonCandidate[] {
  const candidates: PythonCandidate[] = [];
  const add = (command: string, label: string): void => {
    if (command && !candidates.some((item) => item.command === command)) candidates.push({ command, label });
  };
  if (env.HX_EDIT_UNBOUND_PYTHON) add(path.resolve(env.HX_EDIT_UNBOUND_PYTHON), "HX_EDIT_UNBOUND_PYTHON");
  const windows = platform === "win32";
  const runtimes: string[] = [];
  if (packaged) runtimes.push(path.join(resourcesPath, "backend", "runtime"));
  runtimes.push(path.join(root, "build", "backend", "runtime"));
  for (const runtime of runtimes) {
    if (windows) add(path.join(runtime, "python.exe"), "bundled runtime");
    else {
      add(path.join(runtime, "bin", "python3.13"), "bundled runtime");
      add(path.join(runtime, "bin", "python3"), "bundled runtime");
    }
  }
  const environments = [
    root,
    path.join(root, "lib", "legacy"),
    path.join(home, "Applications", "HX Edit Unbound"),
    path.join(home, "Applications", APP_DATA_FOLDER),
  ];
  if (!windows) environments.push(path.join(home, "Library", "Application Support", APP_DATA_FOLDER));
  for (const folder of environments) {
    add(
      path.join(folder, ".venv", windows ? "Scripts" : "bin", windows ? "python.exe" : "python3"),
      "virtual environment",
    );
  }
  if (windows) add("python", "python on PATH");
  else {
    add("python3", "python3 on PATH");
    add("python", "python on PATH");
  }
  return candidates;
}

export function defaultRun(command: string, args: string[]): { status: number | null } | null {
  return spawnSync(command, args, { encoding: "utf8", timeout: 20000, stdio: ["ignore", "ignore", "pipe"] });
}

/** Whether a Python has what workbench_demo.py imports (msgpack and Pillow). `run` is for tests. */
export function pythonWorks(command: string, { run = defaultRun }: Pick<ResolvePythonOptions, "run"> = {}): boolean {
  try {
    const result = run ? run(command, ["-E", "-s", "-c", PYTHON_IMPORTS]) : null;
    return !!result && result.status === 0;
  } catch {
    return false;
  }
}

/**
 * The first candidate Python that runs and has the backend's packages: {command, label}, or null with `tried`
 * listing what was looked at (the caller shows that in its error message).
 */
export function resolvePython({
  locateImpl = locate,
  run = defaultRun,
  ...options
}: ResolvePythonOptions = {}): PythonResolution {
  const tried: string[] = [];
  for (const candidate of pythonCandidates(options)) {
    const command = locateImpl(candidate.command, options);
    if (!command) {
      tried.push(`${candidate.command} (${candidate.label}: not found)`);
      continue;
    }
    if (pythonWorks(command, { run })) return { command, label: candidate.label, tried };
    tried.push(`${command} (${candidate.label}: needs msgpack and Pillow)`);
  }
  return { command: null, label: null, tried };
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
