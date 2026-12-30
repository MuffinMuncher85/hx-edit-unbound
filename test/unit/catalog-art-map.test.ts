import { describe, expect, it } from "vitest";

import { SOURCE_MEMBERS } from "../../src/domain/backend/catalog/catalogManifest";
import { deriveCatalogReadiness } from "../../src/domain/backend/catalog/catalogReadiness";
import { buildFloorArtMap, parseFloorArtMap } from "../../src/main/services/catalog/CatalogArtMap";
import { SYNTHETIC_CONTROLS, SYNTHETIC_MODEL_CATALOG, syntheticMemberBytes } from "../fixtures/catalogFixtures";

const ICONS = { icons: { "amp.png": { render: "amp_render", full: "full/amp_render.png" } } };
const INPUTS = { catalogSha256: "a".repeat(64), symbolsSha256: "b".repeat(64), iconsSha256: "c".repeat(64) };

describe("generated Floor art map", () => {
  it("maps managed symbols and categories to application-owned pictures only", () => {
    const map = buildFloorArtMap({
      catalog: SYNTHETIC_MODEL_CATALOG,
      symbols: [{ symbol: "HD2_AmpTest" }],
      icons: ICONS,
      inputs: INPUTS,
      pictureExists: (relative) => relative === "static/img/helix_model_icons/hxedit/amp.png",
    });

    expect(map.pictureSet).toBe("hx-unbound-model-icons-v1");
    expect(map.pictures).toEqual(["static/img/helix_model_icons/hxedit/amp.png"]);
    expect(map.ids).toEqual({ "0": 0 });
    expect(map.symbols).toEqual(["HD2_AmpTest"]);
    expect(map.missing).toEqual([]);
    for (const picture of map.pictures) {
      expect(picture.startsWith("static/img/helix_model_icons/")).toBe(true);
      expect(picture).not.toContain("icons_models");
      expect(picture).not.toContain("icons_category");
    }
    expect(map.inputs).toEqual(INPUTS);
  });

  it("uses the catalog category image when a model has no own image", () => {
    const map = buildFloorArtMap({
      catalog: {
        categories: [{ name: "Amp", image: "category-amp.png", models: [{ id: "HD2_AmpTest" }] }],
      },
      symbols: [{ symbol: "HD2_AmpTest" }],
      icons: ICONS,
      inputs: INPUTS,
      pictureExists: (relative) => relative.endsWith("hxedit/category-amp.png"),
    });
    expect(map.pictures).toEqual(["static/img/helix_model_icons/hxedit/category-amp.png"]);
    expect(map.ids).toEqual({ "0": 0 });
  });

  it("reuses the category picture for Mono/Stereo symbols that the catalog names once", () => {
    const map = buildFloorArtMap({
      catalog: SYNTHETIC_MODEL_CATALOG,
      symbols: [{ symbol: "HD2_AmpTestMono" }, { symbol: "HD2_AmpTestStereo" }],
      icons: ICONS,
      inputs: INPUTS,
      pictureExists: () => true,
    });
    expect(map.ids).toEqual({ "0": 0, "1": 0 });
    expect(map.pictures).toHaveLength(1);
  });

  it("records a missing preset instead of inventing a picture path", () => {
    const map = buildFloorArtMap({
      catalog: SYNTHETIC_MODEL_CATALOG,
      symbols: [{ symbol: "HD2_Unknown" }],
      icons: ICONS,
      inputs: INPUTS,
      pictureExists: () => false,
    });
    expect(map.ids).toEqual({});
    expect(map.missing).toEqual([0]);
    expect(map.pictures).toEqual([]);
  });

  it("validates the generated map structurally", () => {
    const map = buildFloorArtMap({
      catalog: SYNTHETIC_MODEL_CATALOG,
      symbols: [{ symbol: "HD2_AmpTest" }],
      icons: ICONS,
      inputs: INPUTS,
      pictureExists: () => true,
    });
    expect(parseFloorArtMap(map)).not.toBeNull();
    expect(parseFloorArtMap({ ...map, pictureSet: "other" })).toBeNull();
    expect(parseFloorArtMap({ ...map, pictures: "not-an-array" })).toBeNull();
    expect(parseFloorArtMap(null)).toBeNull();
  });

  it("derives Floor Art readiness from the managed snapshot without any HX Edit resource marker", () => {
    const readiness = deriveCatalogReadiness({
      structurallyValid: true,
      members: [...SOURCE_MEMBERS],
      floorArtPictures: true,
    });
    const floorArt = readiness.find((item) => item.capability === "floorArt");
    expect(floorArt?.state).toBe("available");
    expect(floorArt?.missing).toEqual([]);
    expect(syntheticMemberBytes("HX_ModelCatalog.bin").byteLength).toBeGreaterThan(0);
    expect(SYNTHETIC_CONTROLS.input_type.format.length).toBeGreaterThan(0);
  });
});
