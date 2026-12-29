import { describe, expect, it } from "vitest";

import {
  resourceCandidates,
  resolveResources,
  resolveUiAssetsDirectory,
  uiAssetCandidates,
  UI_ASSET_ENV,
} from "../../src/domain/backend/catalog";

describe("HX Edit resource candidates", () => {
  it("follows hx_resources.find_resources order and environment overrides", () => {
    const candidates = resourceCandidates({
      value: "/explicit/res",
      env: {
        HX_EDIT_RES: "/env/res",
        HX_EDIT_SOURCE_DIRECTORY: "/env/source",
        "ProgramFiles(x86)": "C:\\Program Files (x86)",
        ProgramFiles: "C:\\Program Files",
        LOCALAPPDATA: "/local",
      },
      homeDir: "/home/player",
      checkoutRoot: "/repo",
      backendRoot: "/repo/lib/backend",
    });
    expect(candidates.slice(0, 8)).toEqual([
      "/explicit/res",
      "/env/res",
      "/env/res/res",
      "/env/source",
      "/env/source/res",
      "/repo/build/HX Edit/res",
      "/repo/lib/backend/build/HX Edit/res",
      "C:\\Program Files (x86)\\Line6\\HX Edit\\res",
    ]);
    expect(candidates[8]).toBe("C:\\Program Files\\Line6\\HX Edit\\res");
    expect(candidates.slice(9)).toEqual([
      "/local/HX Edit NAM/res",
      "/local/HX Edit NAM/HX Edit/res",
      "/Applications/Line6/HX Edit.app/Contents/Resources",
      "/home/player/Applications/Line6/HX Edit.app/Contents/Resources",
      "/home/player/Library/Application Support/HX Edit NAM/res",
      "/home/player/Library/Application Support/HX Edit NAM/HX Edit/res",
    ]);
  });

  it("uses the home folder when LOCALAPPDATA is absent and resolves the first complete folder", () => {
    const candidates = resourceCandidates({ env: {}, homeDir: "/home/player" });
    expect(candidates).toContain("/home/player/HX Edit NAM/res");
    expect(resolveResources(candidates, (folder) => folder === candidates[3])).toBe(candidates[3]);
    expect(resolveResources(candidates, () => false)).toBeNull();
  });
});

describe("renderer asset candidates", () => {
  it("uses the configured renderer folder when the environment names one", () => {
    const candidates = uiAssetCandidates({
      moduleDir: "/repo/lib/backend/src",
      env: { [UI_ASSET_ENV]: "/packed/renderer" },
    });
    expect(candidates).toEqual(["/packed/renderer"]);
  });

  it("falls back to the checkout and packaged candidates in ui_assets order", () => {
    const candidates = uiAssetCandidates({ moduleDir: "/repo/lib/backend/src" });
    expect(candidates).toEqual([
      "/repo/lib/backend/src/../../../src/renderer",
      "/repo/lib/backend/src/../../src/renderer",
      "/repo/lib/backend/src/../../app.asar.unpacked/src/renderer",
    ]);
    expect(resolveUiAssetsDirectory(candidates, (folder) => folder === candidates[1])).toBe(candidates[1]);
    expect(resolveUiAssetsDirectory(candidates, () => false)).toBe(candidates[0]);
  });
});
