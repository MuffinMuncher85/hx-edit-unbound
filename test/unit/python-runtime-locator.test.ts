import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { PythonRuntimeLocator } from "../../src/main/services/PythonRuntimeLocator";

const folders: string[] = [];

async function workspace(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "hx-python-locator-"));
  folders.push(folder);
  return folder;
}

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

async function touch(file: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, "");
}

function runtimePath(root: string, platform: NodeJS.Platform): string {
  return platform === "win32" ? join(root, "runtime", "python.exe") : join(root, "runtime", "bin", "python3.13");
}

function venvPath(root: string, platform: NodeJS.Platform): string {
  return platform === "win32" ? join(root, ".venv", "Scripts", "python.exe") : join(root, ".venv", "bin", "python3");
}

async function sidecarFiles(root: string): Promise<void> {
  await touch(join(root, "sidecar", "nam", "server.py"));
  await touch(join(root, "sidecar", "nam", "vendor", "helix-lt-nam", "nam2ir.py"));
}

describe("PythonRuntimeLocator", () => {
  for (const platform of ["win32", "darwin"] as const) {
    it(`prefers an explicit override, then a bundled runtime, then the checkout venv (${platform})`, async () => {
      const root = await workspace();
      await sidecarFiles(root);
      const explicit = join(root, "custom", "python");
      const bundled = runtimePath(join(root, "build", "backend"), platform);
      const venv = venvPath(root, platform);
      await touch(explicit);
      await touch(bundled);
      await touch(venv);
      const locator = new PythonRuntimeLocator({
        root,
        platform,
        env: { HX_EDIT_NAM_PYTHON: explicit },
      });
      const result = locator.resolve();
      expect(result.runtime).toMatchObject({
        command: explicit,
        source: "explicit",
        cwd: root,
        script: join(root, "sidecar", "nam", "server.py"),
        converter: join(root, "sidecar", "nam", "vendor", "helix-lt-nam", "nam2ir.py"),
      });
      const fallback = new PythonRuntimeLocator({ root, platform }).resolve();
      expect(fallback.runtime).toMatchObject({ command: bundled, source: "bundled", cwd: root });
      await rm(bundled);
      const fromVenv = new PythonRuntimeLocator({ root, platform }).resolve();
      expect(fromVenv.runtime).toMatchObject({ command: venv, source: "checkout-venv" });
    });
  }

  it("uses a bundle's own runtime, script, converter, requirements and cwd", async () => {
    const root = await workspace();
    const bundle = join(root, "bundle");
    const platform = process.platform;
    const runtime = runtimePath(bundle, platform);
    await touch(runtime);
    await touch(join(bundle, "sidecar", "nam", "server.py"));
    await touch(join(bundle, "sidecar", "nam", "vendor", "helix-lt-nam", "nam2ir.py"));
    await touch(join(bundle, "sidecar", "nam", "requirements-train.txt"));
    const result = new PythonRuntimeLocator({ root, platform, backendRoot: bundle }).resolve();
    expect(result.runtime).toMatchObject({
      command: runtime,
      source: "bundled",
      cwd: bundle,
      script: join(bundle, "sidecar", "nam", "server.py"),
      converter: join(bundle, "sidecar", "nam", "vendor", "helix-lt-nam", "nam2ir.py"),
      requirements: join(bundle, "sidecar", "nam", "requirements-train.txt"),
    });
  });

  it("uses the packaged Resources backend and ignores a PATH-only python", async () => {
    const root = await workspace();
    const resources = await workspace();
    const platform = process.platform;
    const backend = join(resources, "backend");
    const runtime = runtimePath(backend, platform);
    await touch(runtime);
    await touch(join(backend, "sidecar", "nam", "server.py"));
    await touch(join(backend, "sidecar", "nam", "vendor", "helix-lt-nam", "nam2ir.py"));
    const packaged = new PythonRuntimeLocator({
      root,
      packaged: true,
      resourcesPath: resources,
      platform,
    }).resolve();
    expect(packaged.runtime).toMatchObject({ command: runtime, source: "bundled", cwd: backend });

    const bin = join(root, "bin");
    await touch(join(bin, platform === "win32" ? "python.exe" : "python3"));
    const pathOnly = new PythonRuntimeLocator({
      root,
      platform,
      env: { PATH: bin },
    }).resolve();
    expect(pathOnly.runtime).toBeNull();
    expect(pathOnly.tried).not.toContain(join(bin, platform === "win32" ? "python.exe" : "python3"));
    expect(pathOnly.error).toContain("PATH Python is intentionally not used");
  });

  it("falls back after a missing explicit path and explains what it tried", async () => {
    const root = await workspace();
    await sidecarFiles(root);
    const platform = process.platform;
    const venv = venvPath(root, platform);
    await touch(venv);
    const missing = join(root, "missing-python");
    const result = new PythonRuntimeLocator({
      root,
      platform,
      env: { HX_EDIT_NAM_PYTHON: missing },
    }).resolve();
    expect(result.runtime).toMatchObject({ command: venv, source: "checkout-venv" });
    expect(result.tried[0]).toContain(missing);
    expect(result.tried[0]).toContain("explicit");
  });
});
