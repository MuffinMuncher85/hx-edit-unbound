// The object-oriented façade over the path helpers: main-process services depend on this interface instead of the
// loose function module.

import * as paths from "./paths";

export type PathOptions = paths.PathOptions;

export interface IPathResolver {
  repoRoot(): string;
  backendRoot(options?: paths.PathOptions): string;
  namSidecarScript(options?: paths.PathOptions): string;
  namConverterScript(options?: paths.PathOptions): string;
  rendererRoot(options?: paths.PathOptions): string;
  rendererPageRoot(options?: paths.PathOptions): string;
  dataFolder(options?: paths.PlatformOptions): string;
  findResources(options?: paths.PathOptions & paths.PlatformOptions & { override?: string | null }): string | null;
  normalizeResources(picked: string | null | undefined): string | null;
}

export class PathResolver implements IPathResolver {
  /** Implements the `repoRoot` helper in the path resolver module. */
  repoRoot(): string {
    return paths.repoRoot();
  }
  /** Implements the `backendRoot` helper in the path resolver module. */
  backendRoot(options?: paths.PathOptions): string {
    return paths.backendRoot(options);
  }
  /** Implements the `namSidecarScript` helper in the path resolver module. */
  namSidecarScript(options?: paths.PathOptions): string {
    return paths.namSidecarScript(options);
  }
  /** Implements the `namConverterScript` helper in the path resolver module. */
  namConverterScript(options?: paths.PathOptions): string {
    return paths.namConverterScript(options);
  }
  /** Implements the `rendererRoot` helper in the path resolver module. */
  rendererRoot(options?: paths.PathOptions): string {
    return paths.rendererRoot(options);
  }
  /** Implements the `rendererPageRoot` helper in the path resolver module. */
  rendererPageRoot(options?: paths.PathOptions): string {
    return paths.rendererPageRoot(options);
  }
  /** Implements the `dataFolder` helper in the path resolver module. */
  dataFolder(options?: paths.PlatformOptions): string {
    return paths.dataFolder(options);
  }
  /** Finds the resources. */
  findResources(options?: paths.PathOptions & paths.PlatformOptions & { override?: string | null }): string | null {
    return paths.findResources(options);
  }
  /** Normalizes the resources. */
  normalizeResources(picked: string | null | undefined): string | null {
    return paths.normalizeResources(picked);
  }
}
