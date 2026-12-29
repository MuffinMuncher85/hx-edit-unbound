// The single Python interpreter locator for the NAM worker and the pinned Floor tool. It never
// searches PATH: an explicit path, the bundled runtime or the checkout virtual environment only.

import { existsSync } from "node:fs";
import path from "node:path";

import * as pathHelpers from "./paths";

export type PythonRuntimeSource = "explicit" | "bundled" | "checkout-venv";

export interface PythonRuntime {
  command: string;
  script: string;
  cwd: string;
  converter: string;
  requirements: string;
  source: PythonRuntimeSource;
}

export interface PythonRuntimeResolution {
  runtime: PythonRuntime | null;
  error: string | null;
  tried: string[];
}

export interface PythonRuntimeResolver {
  resolve(): PythonRuntimeResolution;
}

export interface PythonRuntimePaths {
  repoRoot(): string;
  namSidecarScript(options?: pathHelpers.PathOptions): string;
  namConverterScript(options?: pathHelpers.PathOptions): string;
}

export interface PythonRuntimeLocatorOptions {
  packaged?: boolean;
  platform?: NodeJS.Platform;
  env?: Record<string, string | undefined>;
  resourcesPath?: string;
  root?: string;
  backendRoot?: string;
  paths?: PythonRuntimePaths;
  exists?: (candidate: string) => boolean;
}

interface Candidate {
  command: string;
  source: PythonRuntimeSource;
}

/** Returns the default resources path. */
function defaultResourcesPath(): string {
  return (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath ?? "";
}

/** Implements the `stringEnv` helper in the python runtime locator module. */
function stringEnv(env: Record<string, string | undefined> | undefined): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(env ?? {})) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

/** Implements the `executableNames` helper in the python runtime locator module. */
function executableNames(platform: NodeJS.Platform): string[] {
  return platform === "win32" ? ["python.exe"] : ["python3.13", "python3"];
}

/** Implements the `venvNames` helper in the python runtime locator module. */
function venvNames(platform: NodeJS.Platform): string[] {
  return platform === "win32" ? ["Scripts/python.exe"] : ["bin/python3.13", "bin/python3"];
}

export class PythonRuntimeLocator {
  private readonly options: PythonRuntimeLocatorOptions;
  private readonly exists: (candidate: string) => boolean;

  /** Initializes the PythonRuntimeLocator instance and its dependencies. */
  constructor(options: PythonRuntimeLocatorOptions = {}) {
    this.options = options;
    this.exists = options.exists ?? existsSync;
  }

  /** Implements the `resolve` operation. */
  resolve(): PythonRuntimeResolution {
    const env = stringEnv(this.options.env);
    const platform = this.options.platform ?? process.platform;
    const root = this.options.root ?? this.paths().repoRoot();
    const bundleRoot = this.bundleRoot(env);
    const tried: string[] = [];
    for (const candidate of this.candidates(env, root, platform, bundleRoot)) {
      const command = path.isAbsolute(candidate.command) ? candidate.command : path.resolve(root, candidate.command);
      if (!this.exists(command)) {
        tried.push(`${command} (${candidate.source}: not found)`);
        continue;
      }
      return {
        runtime: {
          command,
          script: this.script(root, bundleRoot),
          cwd: bundleRoot ?? root,
          converter: this.converter(root, bundleRoot),
          requirements: this.requirements(root, bundleRoot),
          source: candidate.source,
        },
        error: null,
        tried,
      };
    }
    return {
      runtime: null,
      error:
        "No Python runtime was found. Set HX_EDIT_NAM_PYTHON to an absolute Python path or install " +
        "the bundled runtime. PATH Python is intentionally not used.",
      tried,
    };
  }

  /** Implements the `paths` helper in the python runtime locator module. */
  private paths(): PythonRuntimePaths {
    return (
      this.options.paths ?? {
        repoRoot: pathHelpers.repoRoot,
        namSidecarScript: pathHelpers.namSidecarScript,
        namConverterScript: pathHelpers.namConverterScript,
      }
    );
  }

  /** Implements the `bundleRoot` helper in the python runtime locator module. */
  private bundleRoot(env: NodeJS.ProcessEnv): string | null {
    if (env.HX_EDIT_UNBOUND_BACKEND) return path.resolve(env.HX_EDIT_UNBOUND_BACKEND);
    if (this.options.backendRoot && this.isBundle(this.options.backendRoot)) {
      return path.resolve(this.options.backendRoot);
    }
    if (!this.options.packaged) return null;
    return path.join(this.options.resourcesPath ?? defaultResourcesPath(), "backend");
  }

  /** Checks whether the value is a bundle. */
  private isBundle(folder: string): boolean {
    return (
      this.exists(path.join(folder, "sidecar", "nam", "server.py")) ||
      this.exists(path.join(folder, "sidecar", "nam", "vendor", "helix-lt-nam", "nam2ir.py")) ||
      this.exists(path.join(folder, "runtime"))
    );
  }

  /** Implements the `candidates` helper in the python runtime locator module. */
  private candidates(
    env: NodeJS.ProcessEnv,
    root: string,
    platform: NodeJS.Platform,
    bundleRoot: string | null,
  ): Candidate[] {
    const candidates: Candidate[] = [];
    /** Implements the `add` operation. */
    const add = (command: string, source: PythonRuntimeSource): void => {
      if (command && !candidates.some((item) => item.command === command)) candidates.push({ command, source });
    };
    const explicit = env.HX_EDIT_NAM_PYTHON || env.HX_EDIT_UNBOUND_PYTHON;
    if (explicit) add(path.isAbsolute(explicit) ? explicit : path.resolve(root, explicit), "explicit");
    const runtimes = bundleRoot ? [path.join(bundleRoot, "runtime")] : [path.join(root, "build", "backend", "runtime")];
    for (const runtime of runtimes) {
      for (const name of executableNames(platform)) {
        add(path.join(runtime, platform === "win32" ? name : path.join("bin", name)), "bundled");
      }
    }
    for (const name of venvNames(platform)) add(path.join(root, ".venv", name), "checkout-venv");
    return candidates;
  }

  /** Implements the `script` helper in the python runtime locator module. */
  private script(root: string, bundleRoot: string | null): string {
    if (bundleRoot) return path.join(bundleRoot, "sidecar", "nam", "server.py");
    return this.paths().namSidecarScript({
      packaged: false,
      root,
      env: stringEnv(this.options.env),
    });
  }

  /** Implements the `converter` helper in the python runtime locator module. */
  private converter(root: string, bundleRoot: string | null): string {
    if (bundleRoot) return path.join(bundleRoot, "sidecar", "nam", "vendor", "helix-lt-nam", "nam2ir.py");
    return this.paths().namConverterScript({
      packaged: false,
      root,
      env: stringEnv(this.options.env),
    });
  }

  /** Implements the `requirements` helper in the python runtime locator module. */
  private requirements(root: string, bundleRoot: string | null): string {
    const candidates = bundleRoot
      ? [
          path.join(bundleRoot, "sidecar", "nam", "requirements-train.txt"),
          path.join(bundleRoot, "requirements-train.txt"),
        ]
      : [
          path.join(root, "sidecar", "nam", "requirements-train.txt"),
          path.join(root, "lib", "legacy", "requirements-train.txt"),
        ];
    return candidates.find((candidate) => this.exists(candidate)) ?? candidates[0]!;
  }
}

/** Resolves the python runtime. */
export function resolvePythonRuntime(options: PythonRuntimeLocatorOptions = {}): PythonRuntimeResolution {
  return new PythonRuntimeLocator(options).resolve();
}
