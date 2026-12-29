import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  GEARS,
  INSTRUMENTS,
  VERSIONS,
  applySavedView,
  asciiName,
  checkNam,
  dataGear,
  decorateEntry,
  defaultViewState,
  instrumentAuto,
  instrumentOf,
  isValidExportName,
  isValidViewState,
  keepEnd,
  libraryRow,
  libraryRows,
  lightName,
  modeTag,
  parseIconRules,
  pickIcon,
  pickerGroups,
  iconFor,
  slotNames,
  updateViewState,
  versionExportName,
  versionFileName,
  versionQuality,
  validateSlotInventory,
  type CatalogEntry,
  type IconResolver,
} from "../../src/domain/backend/library";
import { modelName, toneUrl } from "../../src/domain/backend/tone3000";

function namBytes(metadata = { gear_type: "amp" }, architecture = "WaveNet"): Uint8Array {
  return Buffer.from(JSON.stringify({ architecture, weights: [0.1], metadata }));
}

describe("NAM library rules", () => {
  it("splits instruments by gear and names, and keeps explicit choices", () => {
    expect(instrumentAuto({ name: "Fender Bassman", gear: "amp" })).toBe("guitar");
    expect(instrumentAuto({ name: "Bassbreaker", gear: "amp" })).toBe("guitar");
    expect(instrumentAuto({ name: "SVT Bass", gear: "pedal" })).toBe("bass");
    expect(instrumentAuto({ name: "Darkglass B7K", gear: "pedal" })).toBe("bass");
    expect(instrumentAuto({ name: "Markbass", gear: "amp" })).toBe("bass");
    expect(instrumentAuto({ name: "Clean", gear: "cab" })).toBe("guitar");
    expect(instrumentAuto({ name: "Clean", gear: "preamp" })).toBe("guitar");
    expect(instrumentAuto({ name: "Clean", gear: "pedal" })).toBe("any");
    expect(instrumentAuto({ name: "Clean", gear: "amp", irName: "Aguilar" })).toBe("bass");
    expect(instrumentOf({ name: "Bass", gear: "pedal", instrument: "guitar" })).toBe("guitar");
    expect(instrumentOf({ name: "Bass", gear: "pedal", instrument: "synth" })).toBe("bass");
  });

  it("maps NAM trainer metadata gear to library gear", () => {
    expect(dataGear(namBytes({ gear_type: "amp_cab" }))).toBe("amp-cab");
    expect(dataGear(namBytes({ gear_type: "pedal_amp" }))).toBe("pedal");
    expect(dataGear(namBytes({ gear_type: "preamp" }))).toBe("amp");
    expect(dataGear(namBytes({ gear_type: "studio" }))).toBe("outboard");
    expect(dataGear(namBytes({ gear_type: "unknown" }))).toBe("");
    expect(dataGear(Buffer.from("not json"))).toBe("");
    expect(dataGear(Buffer.from("[]"))).toBe("");
  });

  it("validates NAM model files with the Python messages", () => {
    expect(() => checkNam(namBytes())).not.toThrow();
    expect(() => checkNam(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), namBytes()]))).not.toThrow();
    for (const bad of [
      Buffer.from(""),
      Buffer.from("not json"),
      Buffer.from("[]"),
      Buffer.from('{"architecture": "WaveNet"}'),
      Buffer.from('{"weights": []}'),
      Buffer.from([0xff, 0xfe, 0x00]),
    ]) {
      expect(() => checkNam(bad)).toThrow("not a NAM capture");
    }
    expect(() => checkNam(Buffer.from('{"architecture": "WaveNet"}'))).toThrow(
      "not a NAM capture (no model architecture and weights)",
    );
  });

  it("classifies a version fit error", () => {
    expect(versionQuality(0.03)).toBe("same");
    expect(versionQuality(0)).toBe("same");
    expect(versionQuality(0.031)).toBe("different");
    expect(versionQuality(Number.NaN)).toBe("unknown");
    expect(versionQuality(-1)).toBe("unknown");
    expect(versionQuality("0.01")).toBe("unknown");
    expect(versionQuality(undefined)).toBe("unknown");
  });

  it("makes ascii names and keeps the end of long names like nam_convert", () => {
    expect(asciiName("LA-2A Classic – Medium")).toBe("LA-2A Classic - Medium");
    expect(asciiName("Plexi ünïcode")).toBe("Plexi ncode");
    expect(asciiName("  a   b  ")).toBe("a b");
    expect(asciiName("")).toBe("Preview");
    expect(keepEnd("Marshall 1959BJA SUPER BOWL SETTINGS")).toBe("Marshall 195~UPER BOWL SETTINGS");
    expect(keepEnd("Fuzz Factory V-4 G-6 C-10 D-5 S-10")).toBe("Fuzz Factory~G-6 C-10 D-5 S-10");
    expect(keepEnd("A very long capture name that is the same all the way through")).toBe(
      "A very long~ll the way through",
    );
    expect(keepEnd("TS9 Drive 6")).toBe("TS9 Drive 6");
    expect(keepEnd("Plexi  . ", 31)).toBe("Plexi");
  });

  it("names duplicated User IR slots by their endings and numbers", () => {
    const entries = {
      id1: { name: "Plexi", irName: "plexi", added: "2024-01-02" },
      id2: { name: "Plexi", irName: "Plexi", added: "2024-01-01" },
      id3: { name: "Super Reverb", irName: "Super Reverb", added: "2024-01-01" },
    };
    expect(slotNames(entries)).toEqual({ id1: "Plexi 2", id2: "Plexi", id3: "Super Reverb" });
    expect(slotNames(entries)).toEqual(slotNames(entries));
    expect(versionExportName(entries, "id3", "pedal")).toBe("Super Reverb PED");
    expect(versionExportName(entries, "id2", "light16")).toBe("Plexi L16");
    expect(lightName("Fuzz Factory V-4~10 D-5 S-0", 0)).toBe("Fuzz Factory V-4~10 D-5 S-0 PED.wav");
    expect(lightName("Fuzz Factory V-4~10 D-5 S-0", 16)).toBe("Fuzz Factory V-4~10 D-5 S-0 L16.nam");
    expect(lightName("Plexi", 23)).toBe("Plexi A2.nam");
    expect(modeTag("pedal")).toBe(" PED");
    expect(modeTag("16-quick")).toBe(" L16");
    expect(modeTag("14-standard")).toBe(" L14");
    expect(modeTag("original")).toBe("");
    expect([
      isValidExportName("Deluxe"),
      isValidExportName("nested/name"),
      isValidExportName(".."),
      isValidExportName("Deluxe "),
      isValidExportName("a:b"),
    ]).toEqual([true, false, false, false, false]);
    if (!("pedal" in VERSIONS)) throw new Error("missing version");
    expect(versionFileName("ab".repeat(32), "pedal")).toBe(`${"ab".repeat(32)}.pedal.wav`);
  });

  it("decorates catalog entries with version quality and slot evidence", () => {
    const raw: CatalogEntry = {
      name: "Plexi",
      irName: "Plexi",
      gear: "amp-cab",
      format: ".nam",
      versions: { pedal: { error: 0.01 }, light16: { error: 0.5 }, bogus: {} },
      defaultVersion: "pedal",
    };
    const decorated = decorateEntry("id1", raw, {
      payloads: new Set(["payload-1"]),
      versionPayloads: new Map([["payload-2", { identity: "id1", key: "light16" }]]),
      slotInventory: {
        generation: 2,
        state: "verified",
        entries: [
          [29, "payload-1"],
          [30, "payload-2"],
          [31, "payload-2"],
        ],
        remembered: new Set([29]),
      },
      pendingSlots: new Map([
        [3, "id1"],
        [4, "other"],
      ]),
    });
    expect(decorated.versions).toEqual({
      pedal: { error: 0.01, quality: "same" },
      light16: { error: 0.5, quality: "different" },
    });
    expect(decorated.irSlots).toEqual([29]);
    expect(decorated.versionSlots).toEqual({ light16: [30, 31] });
    expect(decorated.rememberedSlots).toEqual([29]);
    expect(decorated.pendingSlots).toEqual([3]);
    expect(decorated.canTrain).toBe(true);
    expect(decorateEntry("wav", { format: ".wav" }, { originalAvailable: false }).canTrain).toBe(false);
    expect(decorateEntry("wav", { format: ".wav" }, { originalAvailable: true }).canTrain).toBe(true);
  });

  it("shapes a library row like nam_library.library_row", () => {
    const decorated = decorateEntry(
      "id1",
      {
        name: "Plexi",
        irName: "Plexi",
        gear: "amp-cab",
        format: ".nam",
        added: "2026-01-02",
        source: "https://www.tone3000.com/tones/42",
        icon: "brit_gold_head",
        instrument: "bass",
        versions: { pedal: { error: 0.01 }, light16: { error: 0.5 }, bogus: {} },
        defaultVersion: "pedal",
      },
      {
        payloads: new Set(["payload-1"]),
        versionPayloads: new Map([["payload-2", { identity: "id1", key: "light16" }]]),
        slotInventory: {
          generation: 1,
          state: "verified",
          entries: [
            [29, "payload-1"],
            [30, "payload-2"],
          ],
          remembered: new Set([29]),
        },
        pendingSlots: new Map([[3, "id1"]]),
      },
    );
    const icons: IconResolver = {
      iconFor: () => "brit_gold_head",
      iconAuto: () => "brit_gold_head",
      iconChosen: (entry, icon) => icon === entry.icon,
    };
    expect(libraryRow("id1", decorated, icons)).toEqual({
      id: "id1",
      name: "Plexi",
      gear: "amp-cab",
      gearLabel: "Amp + cab",
      aliases: ["Plexi"],
      added: "2026-01-02",
      source: "https://www.tone3000.com/tones/42",
      irSlots: [29],
      versionSlots: { light16: [30] },
      slotState: "verified",
      rememberedSlots: [29],
      canTrain: true,
      pendingSlots: [3],
      icon: "brit_gold_head",
      iconChosen: true,
      iconAuto: "brit_gold_head",
      instrument: "bass",
      instrumentChosen: true,
      versions: [
        { key: "light16", label: "Light", block: "NAM Lite 16", quality: "different", error: 0.5 },
        { key: "pedal", label: "Pedal", block: "NAM Pedal", quality: "same", error: 0.01 },
      ],
      defaultVersion: "pedal",
    });
    const fallback = libraryRow("id2", {
      name: "TS9",
      gear: "pedal",
      versions: { pedal: {} },
      defaultVersion: "light16",
    });
    expect(fallback.versions).toEqual([
      { key: "pedal", label: "Pedal", block: "NAM Pedal", quality: "unknown", error: undefined },
    ]);
    expect(fallback.defaultVersion).toBe("original");
    expect(fallback.instrument).toBe("any");
    expect(fallback.instrumentChosen).toBe(false);
    expect(fallback.icon).toBe("");
    expect(libraryRows({ a: { name: "A", gear: "" } })).toHaveLength(1);
    expect(GEARS[""]).toBe("Unsorted");
    expect(INSTRUMENTS.any).toBe("Both");
  });

  it("validates and persists the library view fields", () => {
    const current = defaultViewState();
    expect(isValidViewState(current)).toBe(true);
    expect(
      applySavedView({ filter: "pedal", instrument: "bass", layout: "grid", sortKey: "added", sortDirection: -1 }),
    ).toMatchObject({
      filter: "pedal",
      instrument: "bass",
      layout: "grid",
      sortKey: "added",
      sortDirection: -1,
      selected: null,
      query: "",
    });
    expect(applySavedView({ filter: "nope", layout: "grid", sortDirection: 2 })).toMatchObject({
      filter: "*",
      layout: "grid",
      sortDirection: 1,
    });
    expect(applySavedView(null)).toEqual(defaultViewState());
    expect(updateViewState(current, { selected: "missing" }, new Set(["here"]))).toBeNull();
    expect(updateViewState(current, { query: "x".repeat(301) }, new Set())).toBeNull();
    expect(updateViewState(current, { extra: 1 }, new Set())).toBeNull();
    expect(updateViewState(current, { layout: "grid" }, new Set())).toMatchObject({
      changed: true,
      keptChanged: true,
      view: { layout: "grid", revision: 1 },
    });
    const selected = updateViewState(current, { selected: "here", query: "plex" }, new Set(["here"]));
    expect(selected).toMatchObject({
      changed: true,
      keptChanged: false,
      view: { selected: "here", query: "plex", revision: 1 },
    });
    expect(updateViewState(current, { query: "" }, new Set())).toEqual({
      view: current,
      changed: false,
      keptChanged: false,
    });
    expect(updateViewState(current, { revision: 50 }, new Set())).toEqual({
      view: current,
      changed: false,
      keptChanged: false,
    });
  });

  it("validates the slot inventory view", () => {
    const content = "ab".repeat(32);
    expect(
      validateSlotInventory({
        epoch: 1,
        state: "verified",
        entries: [
          [1, content],
          [2, content],
        ],
        remembered: [1],
      }),
    ).toEqual({
      generation: 1,
      state: "verified",
      entries: [
        [1, content],
        [2, content],
      ],
      remembered: new Set([1]),
    });
    expect(validateSlotInventory({ epoch: -1, state: "verified", entries: [] })).toBeNull();
    expect(validateSlotInventory({ epoch: 1, state: "nope", entries: [] })).toBeNull();
    expect(
      validateSlotInventory({
        epoch: 1,
        state: "verified",
        entries: [
          [1, content],
          [1, content],
        ],
      }),
    ).toBeNull();
    expect(validateSlotInventory({ epoch: 1, state: "verified", entries: [[0, content]] })).toBeNull();
    expect(validateSlotInventory({ epoch: 1, state: "verified", entries: [[1, "xyz"]] })).toBeNull();
    expect(
      validateSlotInventory({ epoch: 1, state: "verified", entries: [[1, content]], remembered: ["1"] }),
    ).toBeNull();
  });
});

describe("capture icon rules", () => {
  const rules = parseIconRules(
    JSON.parse(readFileSync(resolve("src/renderer/images/nam_capture_icons/icons.json"), "utf8")),
  );

  it("picks the same icons as capture_icons for known gear names", () => {
    const cases: Array<[string, string | null, string]> = [
      ["Mesa Boogie Dual Rectifier Rev F", "amp-cab", "diamond_plate_head"],
      ["Fender Super Reverb 1965", "amp-cab", "blackface_combo"],
      ["D-Lux-556392-Lite", "amp", "small_blackface_combo"],
      ["EVH 5150III 100S", "amp", "striped_metal_head"],
      ["Allure_70s_WhoWatt_100", "", "vintage_grey_head"],
      ["Tube Screamer Gain4-d597bcaa-Lite", "pedal", "green_screamer"],
      ["APP-SD1-Boost-III-687bde2e-Lite", "pedal", "yellow_compact"],
      ["NAM P Klon Gain0 75ac5908", "pedal", "gold_overdrive"],
      ["Dunlop Cry Baby", "pedal", "wah_pedal"],
      ["'76 Marshall 4x12 G12M Blackbacks IR", null, "closed_4x12"],
      ["Orange V30 4x12", null, "orange_4x12"],
      ["Marshall JCM800", "amp", "brit_gold_head"],
      ["FNDR BFSR VB Edge WRM2 CAB FREE", "amp-cab", "blackface_combo"],
      ["Walrus Slo", "pedal", "reverb_box"],
      ["Soldano SLO-100", "amp", "chrome_panel_head"],
    ];
    for (const [name, gear, expected] of cases) expect(pickIcon(name, gear, rules)).toBe(expected);
  });

  it("uses a stable generic picture for unmatched names", () => {
    const first = pickIcon("KD-EV53-RH-D-75", "amp-cab", rules);
    expect(first).toMatch(/^gen_combo_/);
    expect(pickIcon("KD-EV53-RH-D-75", "amp-cab", rules)).toBe(first);
    expect(pickIcon("Zzyzx", "pedal", rules)).toMatch(/^gen_pedal_/);
    expect(pickIcon("Zzyzx", "amp", rules)).toMatch(/^gen_head_/);
    expect(pickIcon("", null, rules)).toBe(pickIcon("", null, rules));
  });

  it("honours known and uploaded choices and lists the picker groups", () => {
    expect(iconFor({ name: "Ibanez TS9", gear: "pedal" }, rules)).toBe("green_screamer");
    expect(iconFor({ name: "Ibanez TS9", gear: "pedal", icon: "wah_pedal" }, rules)).toBe("wah_pedal");
    expect(iconFor({ name: "Ibanez TS9", gear: "pedal", icon: "../../evil" }, rules)).toBe("green_screamer");
    expect(iconFor({ name: "Ibanez TS9", gear: "pedal", icon: "u_0123456789abcdef" }, rules, () => true)).toBe(
      "u_0123456789abcdef",
    );
    expect(iconFor({ name: "Ibanez TS9", gear: "pedal", icon: "u_0123456789abcdef" }, rules)).toBe("green_screamer");
    expect(pickerGroups(rules).map((group) => group.label)).toEqual([
      "Amps",
      "Amp + cab",
      "Cabs",
      "Pedals",
      "Other gear",
    ]);
    const listed = pickerGroups(rules).flatMap((group) => group.ids);
    expect([...listed].sort()).toEqual([...rules.iconIds].sort());
    expect(rules.iconIds.length).toBeGreaterThanOrEqual(100);
  });
});

describe("Python parity for pure library rules", () => {
  it("matches nam_library, nam_modes, tone_session and capture_icons", () => {
    const python = resolve(".venv/bin/python");
    try {
      readFileSync(python);
    } catch {
      return;
    }
    const scratch = mkdtempSync(join(tmpdir(), "hx-library-parity-"));
    try {
      const script = `
import json, sys
from pathlib import Path
sys.path.insert(0, 'lib/legacy/src')
import nam_library, nam_modes, capture_icons, tone_session, tone3000
entries = {
  'id1': {'name':'Plexi','irName':'plexi','added':'2024-01-02'},
  'id2': {'name':'Plexi','irName':'Plexi','added':'2024-01-01'},
  'id3': {'name':'Long name keeping the end','irName':'Long name keeping the end','added':'2024-01-01'},
  'id4': {'name':'Long name keeping the end','irName':'Long name keeping the end','added':'2024-01-03'},
}
icons = ['Mesa Boogie Dual Rectifier Rev F','Fender Super Reverb 1965','Allure_70s_WhoWatt_100',
         'Tube Screamer Gain4-d597bcaa-Lite','KD-EV53-RH-D-75','Zzyzx','']
out = {
  'slotNames': nam_library.slot_names(entries),
  'instruments': [nam_library.instrument_auto(e) for e in [
    {'name':'Fender Bassman','gear':'amp'}, {'name':'SVT Bass','gear':'pedal'},
    {'name':'Clean','gear':'cab'}, {'name':'Clean','gear':'pedal'}]],
  'keepEnd': [nam_library.keep_end('Marshall 1959BJA SUPER BOWL SETTINGS'),
              nam_library.keep_end('A very long capture name that is the same all the way through')],
  'ascii': [nam_library.ascii_name('LA-2A Classic – Medium'), nam_library.ascii_name('Plexi ünïcode')],
  'light': [nam_modes.light_name(Path('Fuzz Factory V-4~10 D-5 S-0.nam'), 0),
            nam_modes.light_name(Path('Plexi.nam'), 23)],
  'picks': [capture_icons.pick(name, None) for name in icons],
  'models': [tone_session.model_name({'id':7,'name':''}),
             tone_session.model_name({'id':7,'name':'CON.txt'}),
             tone_session.model_name({'id':987654321,'name':'A very long / name: with ünïcode <chars> and a lot more to cut'})],
  'toneUrls': [tone3000.tone_url({'id':42,'url':'https://www.tone3000.com/tones/42'}),
               tone3000.tone_url({'id':42,'url':'https://evil.example/tones/42'})],
}
print(json.dumps(out))
`;
      const output = JSON.parse(
        execFileSync(python, ["-c", script], {
          cwd: resolve("."),
          encoding: "utf8",
          env: { ...process.env, LOCALAPPDATA: scratch },
        }),
      ) as {
        slotNames: Record<string, string>;
        instruments: string[];
        keepEnd: string[];
        ascii: string[];
        light: string[];
        picks: string[];
        models: string[];
        toneUrls: string[];
      };
      const entries = {
        id1: { name: "Plexi", irName: "plexi", added: "2024-01-02" },
        id2: { name: "Plexi", irName: "Plexi", added: "2024-01-01" },
        id3: { name: "Long name keeping the end", irName: "Long name keeping the end", added: "2024-01-01" },
        id4: { name: "Long name keeping the end", irName: "Long name keeping the end", added: "2024-01-03" },
      };
      expect(slotNames(entries)).toEqual(output.slotNames);
      expect([
        instrumentAuto({ name: "Fender Bassman", gear: "amp" }),
        instrumentAuto({ name: "SVT Bass", gear: "pedal" }),
        instrumentAuto({ name: "Clean", gear: "cab" }),
        instrumentAuto({ name: "Clean", gear: "pedal" }),
      ]).toEqual(output.instruments);
      expect([
        keepEnd("Marshall 1959BJA SUPER BOWL SETTINGS"),
        keepEnd("A very long capture name that is the same all the way through"),
      ]).toEqual(output.keepEnd);
      expect([asciiName("LA-2A Classic – Medium"), asciiName("Plexi ünïcode")]).toEqual(output.ascii);
      expect([lightName("Fuzz Factory V-4~10 D-5 S-0", 0), lightName("Plexi", 23)]).toEqual(output.light);
      const icons = [
        "Mesa Boogie Dual Rectifier Rev F",
        "Fender Super Reverb 1965",
        "Allure_70s_WhoWatt_100",
        "Tube Screamer Gain4-d597bcaa-Lite",
        "KD-EV53-RH-D-75",
        "Zzyzx",
        "",
      ];
      const rules = parseIconRules(
        JSON.parse(readFileSync(resolve("src/renderer/images/nam_capture_icons/icons.json"), "utf8")),
      );
      expect(icons.map((name) => pickIcon(name, null, rules))).toEqual(output.picks);
      expect([
        modelName({ id: 7, name: "" }),
        modelName({ id: 7, name: "CON.txt" }),
        modelName({ id: 987654321, name: "A very long / name: with ünïcode <chars> and a lot more to cut" }),
      ]).toEqual(output.models);
      expect([
        toneUrl({ id: 42, url: "https://www.tone3000.com/tones/42" }),
        toneUrl({ id: 42, url: "https://evil.example/tones/42" }),
      ]).toEqual(output.toneUrls);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
