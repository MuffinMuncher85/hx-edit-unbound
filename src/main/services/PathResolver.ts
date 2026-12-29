// The object-oriented façade over the path helpers: main-process services depend on this interface instead of the
// loose function module.

import * as paths from "./paths";

export type PythonResolution = paths.PythonResolution;
export type PathOptions = paths.PathOptions;

export interface IPathResolver {
  repoRoot(): string;
  backendRoot(options?: paths.PathOptions): string;
  backendScript(options?: paths.PathOptions): string;
  namSidecarScript(options?: paths.PathOptions): string;
  namConverterScript(options?: paths.PathOptions): string;
  rendererRoot(options?: paths.PathOptions): string;
  rendererPageRoot(options?: paths.PathOptions): string;
  dataFolder(options?: paths.PlatformOptions): string;
  findResources(options?: paths.PathOptions & paths.PlatformOptions & { override?: string | null }): string | null;
  normalizeResources(picked: string | null | undefined): string | null;
  resolvePython(options?: paths.ResolvePythonOptions): paths.PythonResolution;
}

export class PathResolver implements IPathResolver {
  repoRoot(): string {
    return paths.repoRoot();
  }
  backendRoot(options?: paths.PathOptions): string {
    return paths.backendRoot(options);
  }
  backendScript(options?: paths.PathOptions): string {
    return paths.backendScript(options);
  }
  namSidecarScript(options?: paths.PathOptions): string {
    return paths.namSidecarScript(options);
  }
  namConverterScript(options?: paths.PathOptions): string {
    return paths.namConverterScript(options);
  }
  rendererRoot(options?: paths.PathOptions): string {
    return paths.rendererRoot(options);
  }
  rendererPageRoot(options?: paths.PathOptions): string {
    return paths.rendererPageRoot(options);
  }
  dataFolder(options?: paths.PlatformOptions): string {
    return paths.dataFolder(options);
  }
  findResources(options?: paths.PathOptions & paths.PlatformOptions & { override?: string | null }): string | null {
    return paths.findResources(options);
  }
  normalizeResources(picked: string | null | undefined): string | null {
    return paths.normalizeResources(picked);
  }
  resolvePython(options?: paths.ResolvePythonOptions): paths.PythonResolution {
    return paths.resolvePython(options);
  }
}
