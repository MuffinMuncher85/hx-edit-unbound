import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { realGearArtFolder } from "../../src/main/services/RealGearArt";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), "hx-real-gear-"));
  roots.push(root);
  return root;
}

function picture(folder: string, name = "amp.png"): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, name), "png");
}

describe("realGearArtFolder", () => {
  it("prefers the variant subfolder of a recorded shared folder", () => {
    const root = workspace();
    const folder = join(root, "art", "real-gear");
    picture(join(folder, "named"));
    picture(join(folder, "plain"));
    const settings = { showGearAs: "real-named", realNames: true, realGearArt: { folder, variant: "named" } };
    expect(realGearArtFolder(settings, {}, root)).toBe(join(folder, "named"));
    expect(realGearArtFolder({ ...settings, showGearAs: "real-plain" }, {}, root)).toBe(join(folder, "plain"));
  });

  it("accepts a direct custom folder with pictures", () => {
    const root = workspace();
    const folder = join(root, "custom");
    picture(folder);
    const settings = { showGearAs: "real-named", realNames: true, realGearArt: folder };
    expect(realGearArtFolder(settings, {}, root)).toBe(folder);
  });

  it("never uses a real-gear folder for 3D or Helix display choices", () => {
    const root = workspace();
    const folder = join(root, "art", "real-gear");
    picture(join(folder, "named"));
    const art = { folder, variant: "named" };
    expect(realGearArtFolder({ showGearAs: "real-3d", realNames: true, realGearArt: art }, {}, root)).toBeNull();
    expect(realGearArtFolder({ showGearAs: "helix-3d", realNames: false, realGearArt: art }, {}, root)).toBeNull();
  });

  it("falls back to the data folder when the choice names real gear but no folder is recorded", () => {
    const root = workspace();
    picture(join(root, "art", "real-gear", "named"));
    const settings = { showGearAs: "real-named", realNames: true };
    expect(realGearArtFolder(settings, {}, root)).toBe(join(root, "art", "real-gear", "named"));
  });

  it("returns null when the chosen folder has no pictures", () => {
    const root = workspace();
    const folder = join(root, "art", "real-gear");
    mkdirSync(join(folder, "named"), { recursive: true });
    const settings = { showGearAs: "real-named", realNames: true, realGearArt: { folder, variant: "named" } };
    expect(realGearArtFolder(settings, {}, root)).toBeNull();
  });

  it("honors an environment folder override", () => {
    const root = workspace();
    const custom = join(root, "override");
    picture(custom);
    const settings = { showGearAs: "real-named", realNames: true };
    expect(realGearArtFolder(settings, { HX_EDIT_REAL_GEAR_ART: custom }, root)).toBe(custom);
  });
});
