import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { floorReadiness } from "../../src/main/services/floor/FloorReadiness";

const folders: string[] = [];
async function workspace(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "hx-floor-ready-"));
  folders.push(folder);
  return folder;
}

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

async function toolRoot(folder: string, contract = 2): Promise<string> {
  const root = join(folder, "tools");
  await mkdir(join(root, "helix-floor", "floor", "auto"), { recursive: true });
  await writeFile(join(root, "helix-floor", "floor", "auto", "floor_look.py"), "# fake\n");
  await writeFile(join(root, "helix-floor", "floor", "store_input.py"), `CONTRACT = ${contract}\n`);
  return root;
}

async function resources(folder: string): Promise<string> {
  const res = join(folder, "res");
  await mkdir(res, { recursive: true });
  for (const name of ["HelixModelDefs.bin", "HX_ModelCatalog.bin", "HelixControls.json"]) {
    await writeFile(join(res, name), "x");
  }
  return res;
}

describe("Floor tool readiness", () => {
  it("requires the tool contract, developer file, HX Edit resources, Python and USB packages", async () => {
    const folder = await workspace();
    const root = await toolRoot(folder);
    const res = await resources(folder);
    const live = join(folder, "live.json");
    await writeFile(live, "{}");
    const ready = floorReadiness({
      settings: { floorLiveJson: live },
      env: { HOME: join(folder, "home") },
      resources: res,
      toolRoots: [root],
      python: true,
      usb: true,
    });
    expect(ready.ready).toBe(true);
    expect(ready.missing).toEqual([]);
    expect(ready.canRead).toBe(true);
    expect(ready.liveJson).toBe(live);
  });

  it("names every missing prerequisite and keeps status reading narrower", async () => {
    const folder = await workspace();
    const root = await toolRoot(folder, 1);
    const missing = floorReadiness({
      settings: {},
      env: { HOME: join(folder, "home") },
      toolRoots: [root],
      python: false,
      usb: false,
    });
    expect(missing.ready).toBe(false);
    expect(missing.canRead).toBe(false);
    expect(missing.missing.join(" | ")).toContain("newer Floor tools");
    expect(missing.missing.join(" | ")).toContain("Developer file");
    expect(missing.missing.join(" | ")).toContain("Python runtime");
    expect(missing.missing.join(" | ")).toContain("USB packages");
    expect(missing.missing.join(" | ")).toContain("Line 6 HX Edit 3.82");

    const readable = floorReadiness({
      settings: {},
      env: { HOME: join(folder, "home") },
      toolRoots: [await toolRoot(folder)],
      python: true,
      usb: true,
    });
    expect(readable.ready).toBe(false);
    expect(readable.canRead).toBe(true);
    expect(readable.missing.join(" | ")).toContain("Developer file");
  });

  it("reports a missing tool checkout", async () => {
    const folder = await workspace();
    const result = floorReadiness({
      settings: {},
      env: { HOME: join(folder, "home") },
      toolRoots: [join(folder, "absent")],
      python: true,
      usb: true,
    });
    expect(result.toolRoot).toBeNull();
    expect(result.missing.join(" | ")).toContain("Floor tools");
  });
});
