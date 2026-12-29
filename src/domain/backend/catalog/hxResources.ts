// Locate HX Edit 3.82's local res folder. The domain builds the same candidate list as hx_resources.py;
// the host supplies the filesystem checks and path normalisation.

export const RESOURCE_MARKERS = ["HelixModelDefs.bin", "HX_ModelCatalog.bin", "HelixControls.json"] as const;

export interface ResourceCandidateOptions {
  /** An explicit folder to try first (HX_EDIT_RES or a caller's argument). */
  value?: string;
  env?: Readonly<Record<string, string | undefined>>;
  /** The user's home directory (Path.home()). */
  homeDir: string;
  /** Repository checkout root, for <root>/build/HX Edit/res. */
  checkoutRoot?: string;
  /** A backend root, for <backend>/build/HX Edit/res. */
  backendRoot?: string;
}

/** Checks whether the value is a windows path. */
function isWindowsPath(path: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(path) || (path.includes("\\") && !path.includes("/"));
}

/** Joins the path. */
function joinPath(base: string, ...parts: string[]): string {
  const separator = isWindowsPath(base) ? "\\" : "/";
  let out = base;
  for (const part of parts) out = `${out.replace(/[\\/]+$/, "")}${separator}${part}`;
  return out;
}

/** Creates a copy without trailing separators. */
function withoutTrailingSeparators(path: string): string {
  if (path === "/" || /^[A-Za-z]:[\\/]$/.test(path)) return path;
  return path.replace(/[\\/]+$/, "");
}

/** Implements the `envCandidates` helper in the HX resources module. */
function envCandidates(env: Readonly<Record<string, string | undefined>>): string[] {
  const candidates: string[] = [];
  for (const name of ["HX_EDIT_RES", "HX_EDIT_SOURCE_DIRECTORY"]) {
    const raw = env[name];
    if (!raw) continue;
    candidates.push(withoutTrailingSeparators(raw), joinPath(raw, "res"));
  }
  return candidates;
}

/** Builds the candidates. */
function buildCandidates(options: ResourceCandidateOptions): string[] {
  const env = options.env ?? {};
  const candidates: string[] = [];
  if (options.value) candidates.push(withoutTrailingSeparators(options.value));
  candidates.push(...envCandidates(env));
  if (options.checkoutRoot) candidates.push(joinPath(options.checkoutRoot, "build", "HX Edit", "res"));
  if (options.backendRoot) candidates.push(joinPath(options.backendRoot, "build", "HX Edit", "res"));
  candidates.push(...programCandidates(env));
  const local = env.LOCALAPPDATA || options.homeDir;
  candidates.push(joinPath(local, "HX Edit NAM", "res"), joinPath(local, "HX Edit NAM", "HX Edit", "res"));
  candidates.push(...macCandidates(options.homeDir));
  return candidates;
}

/** Implements the `programCandidates` helper in the HX resources module. */
function programCandidates(env: Readonly<Record<string, string | undefined>>): string[] {
  const folders = [env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", env.ProgramFiles || "C:\\Program Files"];
  return folders.map((folder) => joinPath(folder, "Line6", "HX Edit", "res"));
}

/** Implements the `macCandidates` helper in the HX resources module. */
function macCandidates(homeDir: string): string[] {
  return [
    "/Applications/Line6/HX Edit.app/Contents/Resources",
    joinPath(homeDir, "Applications", "Line6", "HX Edit.app", "Contents", "Resources"),
    joinPath(homeDir, "Library", "Application Support", "HX Edit NAM", "res"),
    joinPath(homeDir, "Library", "Application Support", "HX Edit NAM", "HX Edit", "res"),
  ];
}

/** The folders to try, in hx_resources.find_resources() order. */
export function resourceCandidates(options: ResourceCandidateOptions): string[] {
  return buildCandidates(options);
}

/** The first candidate the host says holds all the resource markers, or null. */
export function resolveResources(
  candidates: readonly string[],
  isResourceFolder: (folder: string) => boolean,
): string | null {
  return candidates.find((candidate) => isResourceFolder(candidate)) ?? null;
}
