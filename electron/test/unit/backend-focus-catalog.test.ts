import { describe, expect, it } from "vitest";
import { encode } from "@msgpack/msgpack";

import {
  DEFAULT_ASSIGN,
  focusAssignment,
  focusCatalog,
  loadMessagePack,
  NAM_ENGINES,
  NAM_KINDS,
  type FocusCatalog,
  type FocusCatalogInput,
} from "../../src/domain/backend/catalog";

function roundTrip(value: unknown): unknown {
  return loadMessagePack<unknown>(encode(value), { cleanStrings: true });
}

const definitions = [
  {
    symbolicID: "HD2_AmpTest",
    name: "Amp Default Name",
    category: 1,
    load: 30,
    params: [
      { symbolicID: "Drive", name: "Drive", displayType: "drive", valueType: 1, min: 0, max: 1, default: 0.5 },
      {
        symbolicID: "CompAttack",
        name: "Attack",
        displayType: "comp_attack",
        valueType: 1,
        min: 0,
        max: 10,
        default: 1,
      },
      { symbolicID: "Whole", name: "Whole", displayType: "whole", valueType: 0, min: 0, max: 128, default: 0 },
      { symbolicID: "@enabled" },
      { symbolicID: "@stereo" },
      { symbolicID: "StereoOnly", "stereo-only": true },
    ],
  },
  {
    symbolicID: "HD2_DelayTest",
    name: "Delay Default Name",
    category: 9,
    params: [
      { symbolicID: "Time", name: "Time", displayType: "time", valueType: 2, min: 0.1, max: 1, default: 0.5 },
      { symbolicID: "SyncSelect1", name: "Sync", displayType: "sync", min: 1, max: 4 },
      { symbolicID: "TempoSync1", name: "Tempo", displayType: "tempo", min: 1, max: 4 },
      { symbolicID: "@enabled" },
    ],
  },
  {
    symbolicID: "HD2_CabTest",
    name: "Cab Default Name",
    category: 2,
    params: [{ symbolicID: "LowCut", name: "Low Cut", displayType: "lowcut", valueType: 1, min: 20, max: 500 }],
  },
  {
    symbolicID: "HD2_AmpNAMLite",
    name: "NAM Default Name",
    category: 1,
    params: [{ symbolicID: "Drive", name: "Drive", displayType: "drive", valueType: 1 }, { symbolicID: "@enabled" }],
  },
  {
    symbolicID: "HD2_Unlisted",
    name: "Unlisted Model",
    category: 3,
    params: [{ symbolicID: "Gain", name: "Gain", displayType: "gain", valueType: 1 }],
  },
];

const tree = {
  categories: [
    { name: "Favorites", models: [{ id: "HD2_AmpTest", name: "Fav" }] },
    {
      name: "Amp",
      color: "0xFF0000",
      subcategories: [
        {
          id: "guitar",
          name: "Guitar",
          models: [
            {
              id: "HD2_AmpTest",
              name: "US Deluxe",
              image: "amp.png",
              params: [{ Drive: "Drive" }, { CompAttack: "Attack" }, { Whole: "Whole" }, null, { Missing: "Missing" }],
            },
            { id: "HD2_AmpNAMLite", name: "NAM A2 Lite", image: "nam.png", params: [{ Drive: "Drive" }] },
          ],
        },
        { id: "bass", name: "Bass", models: [{ id: "HD2_AmpTest", name: "US Deluxe" }] },
        { id: "nam", name: "NAM", models: [{ id: "HD2_AmpNAMLite", name: "NAM A2 Lite", image: "nam.png" }] },
        { id: "all", name: "All", models: [{ id: "HD2_AmpTest", name: "US Deluxe" }] },
      ],
    },
    {
      name: "Delay",
      color: "0x00FF00",
      subcategories: [
        {
          id: "mono",
          name: "Mono",
          models: [
            {
              id: "HD2_DelayTest",
              name: "Simple Delay",
              image: "delay.png",
              params: [[{ TempoSync1: "Tempo" }, { SyncSelect1: "Sync" }, { Time: "Time" }]],
            },
            { id: "HD2_Hidden", name: "Hidden", image: "hidden.png", hidden: true },
          ],
        },
        { id: "stereo", name: "Stereo", models: [{ id: "HD2_DelayTest", use_subcategory: "mono" }] },
      ],
    },
    {
      name: "Cab",
      color: "0x0000FF",
      models: [{ id: "HD2_CabTest", name: "Cab 2x12", image: "cab.png", params: [{ LowCut: "Low Cut" }] }],
    },
    { name: "NAM Amp", color: "0xB070E0", models: [{ id: "HD2_AmpNAMLite", name: "NAM A2 Lite" }] },
  ],
};

const controls = {
  time_ms: { format: ["0.7", "1.4", "2.8"], isDiscrete: true },
  comp_attack: { alias: "time_ms" },
  drive: { minimumValue: 0, maximumValue: 1, isDiscrete: false },
  time: { format: ["1", "2"], isDiscrete: true },
  whole: { format: ["Off", "On"], isDiscrete: true },
  lowcut: { minimumValue: 20, maximumValue: 500, isDiscrete: false },
};

const fixtures: FocusCatalogInput = {
  definitions: roundTrip(definitions),
  tree: roundTrip(tree),
  controls,
  icons: {
    icons: {
      "amp.png": { render: "amp_render", full: "/some/path/amp_full.png" },
      "delay.png": { render: "delay_render" },
      "nam.png": { render: "nam_render" },
      "cab.png": { render: "cab_render" },
    },
  },
  settings: { floorLook: { assign: { default: "stage", category: { amp: "studio", delay: "missing" } } } },
  folders: {
    models: "/assets/models",
    full: "/assets/full",
    realgear: "/assets/realgear",
    captures: "/assets/captures",
    capturesfull: "/assets/capturesfull",
  },
  modelPictures: new Set(["amp.png", "delay.png", "nam.png", "cab.png"]),
  fullPictures: new Set(["amp_full.png"]),
  realGearPictures: new Set(["amp_render.png"]),
  scenes: { stage: { name: "Stage" }, studio: { name: "Studio" } },
  captureIcons: ["amp_head", "cab_4x12"],
};

function find(list: FocusCatalog, name: string): FocusCatalog["lists"][number] | undefined {
  return list.lists.find((group) => group.name === name);
}

describe("Focus catalog assembly", () => {
  const found = focusCatalog(fixtures);

  it("assigns the Floor look defaults and overrides only valid strings", () => {
    const assignment = focusAssignment(fixtures.settings);
    expect(assignment.default).toBe("stage");
    expect(assignment.category.amp).toBe("studio");
    expect(assignment.category.delay).toBe("missing");
    expect(assignment.category.cab).toBe(DEFAULT_ASSIGN.category.cab);
    expect(focusAssignment({ floorLook: { assign: { category: { amp: 7, cab: "new" } } } })).toEqual({
      default: DEFAULT_ASSIGN.default,
      category: { ...DEFAULT_ASSIGN.category, cab: "new" },
    });
  });

  it("builds models with categories, scenes, tints, pictures and bypass flags", () => {
    expect(Object.keys(found.models).sort()).toEqual(
      ["HD2_AmpNAMLite", "HD2_AmpTest", "HD2_CabTest", "HD2_DelayTest", "HD2_Unlisted"].sort(),
    );
    expect(found.models["HD2_AmpTest"]).toMatchObject({
      name: "US Deluxe",
      category: "Amp",
      key: "amp",
      tint: [255, 0, 0],
      pictures: [
        "https://realgear.focus.example/amp_render.png",
        "https://full.focus.example/amp_full.png",
        "https://models.focus.example/amp.png",
      ],
      picture: "model:amp.png",
      scene: "studio",
      bypass: true,
      stereo: true,
    });
    expect(found.models["HD2_AmpNAMLite"]).toMatchObject({
      name: "NAM A2 Lite",
      category: "NAM",
      key: "amp",
      tint: [176, 112, 224],
      pictures: ["https://models.focus.example/nam.png"],
      picture: "model:nam.png",
      scene: "studio",
      bypass: true,
      stereo: false,
    });
    expect(found.models["HD2_DelayTest"]).toMatchObject({
      name: "Simple Delay",
      category: "Delay",
      key: "delay",
      tint: [0, 255, 0],
      scene: "stage",
      bypass: true,
      stereo: false,
    });
    expect(found.models["HD2_CabTest"]).toMatchObject({
      name: "Cab 2x12",
      category: "Cab",
      key: "cab",
      tint: [0, 0, 255],
      scene: "stage",
      bypass: false,
      stereo: false,
    });
    expect(found.models["HD2_Unlisted"]).toMatchObject({
      name: "Unlisted Model",
      category: "",
      key: "",
      tint: [152, 152, 152],
      pictures: [],
      picture: null,
      scene: "stage",
      bypass: false,
      stereo: false,
    });
  });

  it("orders parameters and resolves aliases, sync switches and discrete kinds", () => {
    const amp = found.models["HD2_AmpTest"];
    expect(amp?.params.map((param) => param.id)).toEqual(["Drive", "CompAttack", "Whole"]);
    expect(amp?.params).toEqual([
      { id: "Drive", name: "Drive", min: 0, max: 1, default: 0.5, display: "drive", kind: "knob" },
      { id: "CompAttack", name: "Attack", min: 0, max: 10, default: 1, display: "comp_attack", kind: "steps" },
      { id: "Whole", name: "Whole", min: 0, max: 128, default: 0, display: "whole", kind: "switch", whole: true },
    ]);
    const delay = found.models["HD2_DelayTest"];
    expect(delay?.params).toEqual([
      {
        id: "Time",
        name: "Time",
        min: 0.1,
        max: 1,
        default: 0.5,
        display: "time",
        kind: "switch",
        sync: { switch: "TempoSync1", note: "SyncSelect1", min: 1 },
      },
    ]);
    expect(found.models["HD2_Unlisted"]?.params).toEqual([
      { id: "Gain", name: "Gain", min: null, max: null, default: null, display: "gain", kind: "knob" },
    ]);
    expect(found.controls).toEqual({
      comp_attack: { format: ["0.7", "1.4", "2.8"], isDiscrete: true },
      drive: { minimumValue: 0, maximumValue: 1, isDiscrete: false },
      gain: {},
      lowcut: { minimumValue: 20, maximumValue: 500, isDiscrete: false },
      sync_note: {},
      time: { format: ["1", "2"], isDiscrete: true },
      whole: { format: ["Off", "On"], isDiscrete: true },
    });
  });

  it("builds picker lists with HX Edit folder rules and NAM exclusions", () => {
    expect(find(found, "Amp")).toEqual({
      name: "Amp",
      tint: [255, 0, 0],
      folders: [
        { name: "Guitar", models: ["HD2_AmpTest"] },
        { name: "Bass", models: ["HD2_AmpTest"] },
      ],
    });
    expect(find(found, "Delay")).toEqual({
      name: "Delay",
      tint: [0, 255, 0],
      folders: [
        { name: "Mono", models: ["HD2_DelayTest"] },
        { name: "Stereo", models: ["HD2_DelayTest"] },
      ],
    });
    expect(find(found, "Cab")).toEqual({
      name: "Cab",
      tint: [0, 0, 255],
      folders: [{ name: "", models: ["HD2_CabTest"] }],
    });
    expect(find(found, "NAM Amp")).toBeUndefined();
    expect(find(found, "Favorites")).toBeUndefined();
  });

  it("builds the picture gallery, capture URLs and NAM kinds", () => {
    expect(found.pictures).toEqual({
      "model:amp.png": {
        name: "US Deluxe",
        group: "Amp",
        urls: [
          "https://realgear.focus.example/amp_render.png",
          "https://full.focus.example/amp_full.png",
          "https://models.focus.example/amp.png",
        ],
      },
      "model:delay.png": {
        name: "Simple Delay",
        group: "Delay",
        urls: ["https://models.focus.example/delay.png"],
      },
      "model:cab.png": {
        name: "Cab 2x12",
        group: "Cab",
        urls: ["https://models.focus.example/cab.png"],
      },
      "capture:amp_head": {
        name: "Amp head",
        group: "NAM",
        urls: ["https://capturesfull.focus.example/amp_head.png", "https://captures.focus.example/amp_head.png"],
      },
      "capture:cab_4x12": {
        name: "Cab 4x12",
        group: "NAM",
        urls: ["https://capturesfull.focus.example/cab_4x12.png", "https://captures.focus.example/cab_4x12.png"],
      },
    });
    expect(found.captures.pictures).toEqual([
      "https://capturesfull.focus.example/{icon}.png",
      "https://captures.focus.example/{icon}.png",
    ]);
    expect(found.nam).toEqual([...NAM_ENGINES]);
    expect(found.nam_kinds).toEqual(NAM_KINDS.map((kind) => ({ name: kind.name, gears: [...kind.gears] })));
    expect(found.scenes).toEqual(fixtures.scenes);
  });
});
