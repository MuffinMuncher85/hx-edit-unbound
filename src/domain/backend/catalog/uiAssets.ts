// The renderer asset folder (ui_assets.py): candidate paths without filesystem checks. The host decides
// which directory exists; the checkout fallback keeps the first candidate when none does.

export const UI_ASSET_ENV = "HX_EDIT_UNBOUND_RENDERER";

export interface UiAssetCandidateOptions {
  env?: Readonly<Record<string, string | undefined>>;
  /** The backend source folder used to derive the fallback candidates. */
  moduleDir: string;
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

/** The configured renderer folder alone, or the checkout and packaged candidates in ui_assets.py order. */
export function uiAssetCandidates(options: UiAssetCandidateOptions): string[] {
  const configured = options.env?.[UI_ASSET_ENV];
  if (configured) return [configured];
  const moduleDir = options.moduleDir;
  return [
    joinPath(moduleDir, "..", "..", "..", "src", "renderer"),
    joinPath(moduleDir, "..", "..", "src", "renderer"),
    joinPath(moduleDir, "..", "..", "app.asar.unpacked", "src", "renderer"),
  ];
}

/** The first existing candidate, or the first candidate when none exists (ui_assets.py's fallback). */
export function resolveUiAssetsDirectory(
  candidates: readonly string[],
  isDirectory: (folder: string) => boolean,
): string {
  return candidates.find((candidate) => isDirectory(candidate)) ?? candidates[0] ?? "";
}
