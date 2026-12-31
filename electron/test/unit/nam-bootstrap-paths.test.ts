import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createNamConverter } from "../../src/main/app/TsDemoBootstrap";
import type { TsDemoBootstrapOptions } from "../../src/main/app/TsDemoBootstrap";
import type { IPathResolver } from "../../src/main/services/PathResolver";

const folders: string[] = [];
async function workspace(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "hx-nam-bootstrap-"));
  folders.push(folder);
  return folder;
}

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

function options(packaged: boolean, root: string, sidecar: string, converter: string): TsDemoBootstrapOptions {
  const paths = {
    repoRoot: () => root,
    backendRoot: () => join(root, "backend"),
    namSidecarScript: () => sidecar,
    namConverterScript: () => converter,
  } as unknown as IPathResolver;
  return {
    app: { isPackaged: packaged },
    paths,
    env: {},
    platform: "darwin",
    pythonRuntime: {
      resolve: () => ({
        runtime: {
          command: "/usr/bin/python3",
          script: sidecar,
          cwd: root,
          converter,
          requirements: join(root, "requirements-train.txt"),
          source: "explicit",
        },
        error: null,
        tried: [],
      }),
    },
  } as unknown as TsDemoBootstrapOptions;
}

describe("createNamConverter", () => {
  it("uses the resolved sidecar and converter paths when both files exist", async () => {
    const root = await workspace();
    const sidecar = join(root, "sidecar", "nam", "server.py");
    const converter = join(root, "sidecar", "nam", "vendor", "helix-lt-nam", "nam2ir.py");
    await mkdir(join(root, "sidecar", "nam"), { recursive: true });
    await mkdir(join(root, "sidecar", "nam", "vendor", "helix-lt-nam"), { recursive: true });
    await writeFile(sidecar, "");
    await writeFile(converter, "");
    expect(createNamConverter(options(true, root, sidecar, converter))).toBeDefined();
  });

  it("returns undefined when either resource path is missing", async () => {
    const root = await workspace();
    const sidecar = join(root, "sidecar", "nam", "server.py");
    const converter = join(root, "sidecar", "nam", "vendor", "helix-lt-nam", "nam2ir.py");
    await mkdir(join(root, "sidecar", "nam"), { recursive: true });
    await writeFile(sidecar, "");
    expect(createNamConverter(options(false, root, sidecar, converter))).toBeUndefined();
    expect(createNamConverter(options(false, root, join(root, "missing.py"), converter))).toBeUndefined();
  });
});
