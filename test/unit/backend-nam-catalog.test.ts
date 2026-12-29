import { describe, expect, it } from "vitest";
import { encode } from "@msgpack/msgpack";

import {
  chosenGearArt,
  clean,
  gearChoice,
  irParameters,
  loadMessagePack,
  modelLoads,
  modelRenderEntries,
  modelRenders,
  modelStereoLoads,
  modelTypes,
  NAM_CATEGORY_GROUPS,
  namCategoryRows,
  namLayers,
  namPedal,
  realGearPictureName,
  sidebarWidth,
} from "../../src/domain/backend/catalog";

function rawModel(
  symbol: string,
  category: number,
  load: number | null = 1.0,
  params: string[] = [],
  loadStereo: number | null = null,
): Record<string, unknown> {
  const entry: Record<string, unknown> = {
    "symbolicID\0": `${symbol}\0`,
    "category\0": category,
    "params\0": params.map((name) => ({ "symbolicID\0": `${name}\0` })),
  };
  if (load !== null) entry["load\0"] = load;
  if (loadStereo !== null) entry["load_stereo\0"] = loadStereo;
  return entry;
}

const definitions = [
  rawModel("HD2_AmpUSDeluxeNrm", 1, 30.0),
  rawModel("HD2_PreampVintage", 13),
  rawModel("HD2_Cab2x12", 2),
  rawModel("HD2_CabMicIr", 19),
  rawModel("HD2_ImpulseResponse1024", 16, 7.0),
  rawModel("HD2_Looper", 15),
  rawModel("HD2_DelayAdriatic", 9, 1.0, ["Time", "@trails"]),
  rawModel("HD2_DistTeemah", 3, 1.0, ["Drive"]),
  rawModel("HD2_ReverbPlate", 10, null, [], 7.93),
  rawModel("HD2_Nothing", 0),
  "not a model",
];

describe("NAM model definition tables", () => {
  it("matches nam_catalog.model_types for raw and cleaned definitions", () => {
    const expected = {
      HD2_AmpUSDeluxeNrm: 1,
      HD2_PreampVintage: 1,
      HD2_Cab2x12: 2,
      HD2_CabMicIr: 2,
      HD2_ImpulseResponse1024: 5,
      HD2_Looper: 6,
      HD2_DelayAdriatic: 7,
      HD2_DistTeemah: 0,
      HD2_ReverbPlate: 0,
    };
    expect(modelTypes(definitions)).toEqual(expected);
    expect(modelTypes(clean(definitions))).toEqual(expected);
  });

  it("matches nam_catalog.model_loads and focus_view stereo loads", () => {
    expect(modelLoads(definitions)).toEqual({
      HD2_AmpUSDeluxeNrm: 30,
      HD2_PreampVintage: 1,
      HD2_Cab2x12: 1,
      HD2_CabMicIr: 1,
      HD2_ImpulseResponse1024: 7,
      HD2_Looper: 1,
      HD2_DelayAdriatic: 1,
      HD2_DistTeemah: 1,
      HD2_ReverbPlate: 7.93,
      HD2_Nothing: 1,
    });
    expect(modelLoads(clean(definitions))).toEqual(modelLoads(definitions));
    expect(modelStereoLoads(definitions)).toEqual({ HD2_ReverbPlate: 7.93 });
    expect(modelLoads(null)).toEqual({});
    expect(modelTypes({})).toEqual({});
  });

  it("decodes raw msgpack defs and cleans them through helixCatalog.loadMessagePack", () => {
    const raw = loadMessagePack<unknown>(encode([definitions[0], definitions[8]]));
    expect(modelLoads(raw)).toEqual({ HD2_AmpUSDeluxeNrm: 30, HD2_ReverbPlate: 7.93 });
    const cleaned = loadMessagePack<unknown>(encode([definitions[0], definitions[8]]), { cleanStrings: true });
    expect(modelTypes(cleaned)).toEqual({ HD2_AmpUSDeluxeNrm: 1, HD2_ReverbPlate: 0 });
  });

  it("collects IR-slot parameters and rejects conflicting duplicates", () => {
    const irModel = {
      "symbolicID\0": "HD2_IrModel\0",
      "params\0": [
        { "symbolicID\0": "Slot\0", "displayType\0": "ir_select\0" },
        { "symbolicID\0": "Gain\0", "displayType\0": "gain\0" },
      ],
    };
    expect(irParameters([irModel])).toEqual({ HD2_IrModel: ["Slot"] });
    const conflict = {
      "symbolicID\0": "HD2_IrModel\0",
      "params\0": [{ "symbolicID\0": "Other\0", "displayType\0": "ir_select\0" }],
    };
    expect(() => irParameters([irModel, conflict])).toThrow("Conflicting IR parameters for HD2_IrModel.");
  });

  it("reads picture render ids from icons.json", () => {
    const icons = {
      icons: {
        "A.png": { render: "render_a", full: "full/a.png" },
        "B.png": { render: "render_b" },
        "C.png": "not an entry",
      },
    };
    expect(modelRenders(icons)).toEqual({ "A.png": "render_a", "B.png": "render_b" });
    expect(modelRenderEntries(icons)).toEqual({
      "A.png": { render: "render_a", full: "full/a.png" },
      "B.png": { render: "render_b" },
    });
  });
});

describe("NAM catalog metadata", () => {
  it("marks category rows with trailing spaces without changing the sources", () => {
    const models = [{ "id\0": "HD2_AmpNAMLite\0", "name\0": "NAM A2 Lite\0", "image\0": "x.png\0", "params\0": [] }];
    const rows = [1, 2, 3, 4, 5].map((index) => namCategoryRows(index, models));
    expect(NAM_CATEGORY_GROUPS.map((group) => group.name)).toEqual([
      "NAM Amp",
      "NAM Amp + cab",
      "NAM Cab",
      "NAM Pedal",
      "NAM Other",
    ]);
    expect(rows.map((row) => row[0]?.["name\0"])).toEqual(
      [1, 2, 3, 4, 5].map((index) => `NAM A2 Lite${" ".repeat(index)}\0`),
    );
    expect(rows.every((row) => row[0]?.["id\0"] === "HD2_AmpNAMLite\0")).toBe(true);
    expect(models[0]?.["name\0"]).toBe("NAM A2 Lite\0");
  });

  it("matches nam_catalog gear choices and their settings fallbacks", () => {
    expect(gearChoice({})).toBe("helix-3d");
    expect(gearChoice({ realNames: true })).toBe("real-3d");
    expect(gearChoice({ realNames: true, showGearAs: "real-named" })).toBe("real-named");
    expect(gearChoice({ realNames: true, realGearArt: { folder: "/art", variant: "plain" } })).toBe("real-plain");
    expect(gearChoice({ realNames: true, realGearArt: '{"folder":"/art","variant":"named"}' })).toBe("real-named");
    expect(gearChoice({ realNames: true, realGearArt: "{bad" })).toBe("real-3d");
    expect(gearChoice({ realNames: true, realGearArt: "/settings" }, { HX_EDIT_REAL_GEAR_ART: "/env" })).toBe(
      "real-named",
    );
    expect(chosenGearArt({ realGearArt: false })).toEqual({ folder: null, variant: null });
  });

  it("validates sidebar widths and NAM feature switches", () => {
    expect(sidebarWidth({ sidebarWidth: 220 })).toBe(220);
    expect(sidebarWidth({ sidebarWidth: 600 })).toBe(600);
    expect(sidebarWidth({ sidebarWidth: 219 })).toBe(0);
    expect(sidebarWidth({ sidebarWidth: "300" })).toBe(0);
    expect(sidebarWidth({ sidebarWidth: true })).toBe(0);
    expect(namPedal({ HX_EDIT_NAM_PEDAL: "1" }, {})).toBe(true);
    expect(namPedal({}, { namPedal: true })).toBe(true);
    expect(namLayers({}, { namPedal: true })).toBe(true);
    expect(namLayers({ HX_EDIT_NAM_LAYERS: "1" }, {})).toBe(true);
    expect(namLayers({}, { namLayers: true })).toBe(true);
    expect(namLayers({}, {})).toBe(false);
  });

  it("builds safe real-gear picture names", () => {
    expect(realGearPictureName("amp_head")).toBe("amp_head.png");
    expect(realGearPictureName("../amp")).toBeNull();
    expect(realGearPictureName("a\\b")).toBeNull();
    expect(realGearPictureName("")).toBeNull();
    expect(realGearPictureName(null)).toBeNull();
  });
});
