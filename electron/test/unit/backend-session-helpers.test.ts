import { describe, expect, it } from "vitest";

import {
  buildLibraryView,
  checkedFloor,
  checkedFloorAsk,
  checkedLayout,
  checkedLibrary,
  checkedScenePin,
  floorView,
  layoutOf,
  lookChange,
  lookView,
  pinsAfter,
  pinned,
  prefs,
  prefsAfter,
  presetLooks,
  scenePinOf,
  settingOn,
  tidyLooks,
} from "../../src/domain/backend";
import { DEFAULT_ASSIGN, focusAssignment } from "../../src/domain/backend/catalog";
import { parseIconRules, pickerGroups } from "../../src/domain/backend/library";

const settings = {
  workbenchPrefs: {
    levels: {
      metric: "peak",
      target: "preset:5",
      custom: -3,
      snapshots: "4",
      signal: "x".repeat(80),
      offsets: {
        "0:1:Clean:1": { dB: 1.25, when: "today" },
        "0:1:Clean:2": { dB: 0 },
        bad: { dB: 2 },
      },
    },
  },
};

const captureId = "a".repeat(64);
const entries = {
  [captureId]: {
    name: "Tone",
    gear: "amp",
    source: "https://www.tone3000.com/tones/123",
    irSlots: [1],
  },
};

describe("workbench settings helpers", () => {
  it("filters and applies preset pins", () => {
    const pins = ["0:1", "7:127", "8:0", "0:128", "bad", "00:01", "0:1"];
    expect(pinned({ presetPins: pins })).toEqual(["0:1", "7:127"]);
    expect(pinsAfter({ presetPins: pins }, { setlist: 0, number: 2, on: true })).toEqual(["0:1", "7:127", "0:2"]);
    expect(pinsAfter({ presetPins: pins }, { setlist: 0, number: 1, on: false })).toEqual(["7:127"]);
    expect(pinsAfter({}, { setlist: true, number: 1, on: true })).toBeNull();
    expect(pinsAfter({}, { setlist: 8, number: 1, on: true })).toBeNull();
    expect(pinsAfter({}, { setlist: 0, number: 1, on: 1 })).toBeNull();
  });

  it("keeps only well-formed preference fields", () => {
    const kept = prefs(settings).levels;
    expect(kept.metric).toBe("peak");
    expect(kept.target).toBe("preset:5");
    expect(kept.custom).toBe(-3);
    expect(kept.snapshots).toBe("4");
    expect(kept.signal as string).toHaveLength(64);
    const offsets = kept.offsets as Record<string, { dB: number; when: string }>;
    expect(offsets["0:1:Clean:1"]).toEqual({ dB: 1.2, when: "today" });
    expect(offsets["0:1:Clean:2"]).toBeUndefined();
    expect(offsets["bad"]).toBeUndefined();
    expect(prefs({ workbenchPrefs: { levels: { metric: "other", snapshots: 4, custom: 5 } } }).levels).toMatchObject({
      metric: "lufs",
      target: "middle",
      custom: null,
      snapshots: "all",
    });
  });

  it("validates preference requests", () => {
    expect(prefsAfter({}, { levels: { metric: "peak" } })?.levels.metric).toBe("peak");
    expect(prefsAfter({}, {})).toBeNull();
    expect(prefsAfter({}, { levels: [] })).toBeNull();
  });

  it("keeps layout, scene pin and launch state with their defaults", () => {
    expect(layoutOf({ workbenchLayout: "stage" })).toBe("stage");
    expect(layoutOf({ workbenchLayout: "bogus" })).toBe("workbench");
    expect(layoutOf(null)).toBe("workbench");
    expect(checkedLayout("classicplus")).toBe("classicplus");
    expect(checkedLayout("classic")).toBeNull();
    expect(scenePinOf({ workbenchScenePin: false })).toBe(false);
    expect(scenePinOf({})).toBe(true);
    expect(checkedScenePin(false)).toBe(false);
    expect(checkedScenePin("no")).toBeNull();
    expect(settingOn({ workbench: false })).toBe(false);
    expect(settingOn({})).toBe(true);
    expect(settingOn(null)).toBe(true);
  });

  it("checks library edits and Floor actions", () => {
    expect(checkedLibrary({ do: "gear", id: captureId, value: "cab" }, entries)).toEqual(["gear", captureId, "cab"]);
    expect(checkedLibrary({ do: "gear", id: captureId, value: "bogus" }, entries)).toBeNull();
    expect(checkedLibrary({ do: "instrument", id: captureId, value: "" }, entries)).toEqual([
      "instrument",
      captureId,
      "",
    ]);
    expect(checkedLibrary({ do: "instrument", id: captureId, value: "synth" }, entries)).toBeNull();
    expect(checkedLibrary({ do: "icon", id: captureId, value: "amp1" }, entries)).toEqual(["icon", captureId, "amp1"]);
    expect(checkedLibrary({ do: "iconDelete", value: "u_0123456789abcdef" }, entries)).toEqual([
      "iconDelete",
      null,
      "u_0123456789abcdef",
    ]);
    expect(checkedLibrary({ do: "iconDelete", value: "bad" }, entries)).toBeNull();
    expect(checkedLibrary({ do: "openSource", id: captureId }, entries)).toEqual([
      "openSource",
      captureId,
      "https://www.tone3000.com/tones/123",
    ]);
    expect(checkedFloor({ do: "load", arg: captureId }, entries)).toBe(`load:${captureId}`);
    expect(checkedFloor({ do: "end" }, entries)).toBe("end");
    expect(checkedFloor({ do: "replace", arg: 128 }, entries)).toBe("replace:128");
    expect(checkedFloor({ do: "replace", arg: 129 }, entries)).toBeNull();
    expect(checkedFloor({ do: "versionDefault", arg: captureId, key: "original" }, entries)).toBe(
      `versionDefault:${captureId}:original`,
    );
    expect(checkedFloor({ do: "versionRemove", arg: captureId, key: "original" }, entries)).toBeNull();
    expect(checkedFloor({ do: "optimize", arg: captureId, key: "light16" }, entries)).toBe(
      `optimize:${captureId}:light16`,
    );
    expect(checkedFloor({ do: "light", arg: captureId, key: "23:quick" }, entries)).toBe(`light:${captureId}:23:quick`);
    expect(checkedFloor({ do: "light", arg: captureId, key: "12:quick" }, entries)).toBeNull();
  });
});

describe("Focus look helpers", () => {
  const scenes = { studio: {}, stage: {} };
  const models = { HD2_Amp: { key: "amp" } };
  const pictures = { "model:x": {} };
  const loaded = { setlist: 0, number: 0, name: "Demo" };

  it("filters stored looks and tidies defaults away", () => {
    const looks = presetLooks({
      presetLooks: {
        "0:0": {
          name: "Demo",
          scene: "stage",
          blocks: { HD2_Amp: { scene: "studio" }, "bad key": { scene: "studio" } },
        },
        "9:9": { name: "Kept", scene: "stage", blocks: {} },
        "99:0": { name: "Dropped", scene: "stage" },
      },
    });
    expect(Object.keys(looks)).toEqual(["0:0", "9:9"]);
    expect(looks["0:0"]?.blocks["bad key"]).toBeUndefined();
    expect(
      tidyLooks(
        { "0:0": { name: "Demo", blocks: { HD2_Amp: { scene: "stage" } } } },
        focusAssignment({}),
        scenes,
        models,
      ),
    ).toEqual({});
  });

  it("builds the look panel view", () => {
    const view = lookView({ floorLook: { assign: { default: "stage" } } });
    expect((view.assign as { default: string }).default).toBe("stage");
    expect(view.factory).toEqual({ default: DEFAULT_ASSIGN.default, category: DEFAULT_ASSIGN.category });
    expect((view.categories as unknown[]).length).toBeGreaterThan(0);
    expect(view.presets).toEqual({});
  });

  it("handles default, preset, block, adopt and clear look changes", () => {
    const changed = lookChange(
      {},
      { scope: "default", category: "default", scene: "studio" },
      loaded,
      scenes,
      pictures,
      models,
    );
    expect((changed.floorLook as { assign: { default: string } }).assign.default).toBe("studio");
    expect(changed.presetLooks).toBeUndefined();

    const presetChanged = lookChange(
      {},
      { scope: "preset", preset: { setlist: 0, number: 0 }, scene: "stage" },
      loaded,
      scenes,
      pictures,
      models,
    );
    expect(presetChanged.presetLooks).toEqual({
      "0:0": { name: "Demo", blocks: {}, scene: "stage" },
    });
    const withBlock = lookChange(
      presetChanged,
      {
        scope: "block",
        preset: { setlist: 0, number: 0 },
        key: "HD2_Amp",
        scene: "studio",
        picture: "model:x",
      },
      loaded,
      scenes,
      pictures,
      models,
    );
    const entry = (withBlock.presetLooks as Record<string, { blocks: Record<string, unknown> }>)["0:0"];
    expect(entry?.blocks["HD2_Amp"]).toEqual({ scene: "studio", picture: "model:x" });

    const adopted = lookChange(
      { presetLooks: { "0:0": { name: "Old", scene: "stage", blocks: {} } } },
      { scope: "preset", preset: { setlist: 0, number: 0 }, adopt: true },
      loaded,
      scenes,
      pictures,
      models,
    );
    expect((adopted.presetLooks as Record<string, { name: string }>)["0:0"]?.name).toBe("Demo");
    const cleared = lookChange(
      presetChanged,
      { scope: "preset", preset: { setlist: 0, number: 0 }, clear: true },
      loaded,
      scenes,
      pictures,
      models,
    );
    expect(cleared.presetLooks).toEqual({});
    expect(
      lookChange(
        {},
        { scope: "preset", preset: { setlist: 1, number: 0 }, scene: "stage" },
        loaded,
        scenes,
        pictures,
        models,
      ),
    ).toEqual({});
    expect(
      lookChange({}, { scope: "preset", preset: { setlist: 0, number: 0 } }, loaded, scenes, pictures, models),
    ).toEqual({});
  });

  it("checks Floor look asks and reduces Floor state to JSON", () => {
    expect(checkedFloorAsk({ do: "refresh" })).toEqual(["refresh", null]);
    expect(checkedFloorAsk({ do: "artGet", variant: "named" })).toEqual(["artGet", "named"]);
    expect(checkedFloorAsk({ do: "artGet", variant: "bad" })).toBeNull();
    expect(checkedFloorAsk({ do: "use", choice: "real-3d" })).toEqual(["use", "real-3d"]);
    expect(checkedFloorAsk({ do: "bogus" })).toBeNull();
    expect(floorView({ packs: [1], ok: true })).toEqual({ packs: [1], ok: true });
    expect(floorView("x")).toEqual({});
  });
});

describe("library view assembly", () => {
  it("uses injected icon rules, picker groups and uploaded pictures", () => {
    const rules = parseIconRules({
      weak: [],
      icons: [
        { id: "amp1", group: "amp", keywords: ["deluxe"] },
        { id: "other1", group: "other", keywords: [] },
      ],
      generic: { amp: ["amp1"], other: ["other1"] },
    });
    expect(pickerGroups(rules).length).toBeGreaterThan(0);
    const view = buildLibraryView(
      {
        [captureId]: { name: "Fender Deluxe", gear: "amp", irSlots: [1], slotState: "verified" },
      },
      {
        iconRules: rules,
        uploadedPictures: { u_0123456789abcdef: "data:image/png;base64,AA==" },
      },
    );
    expect(view.rows[0]?.name).toBe("Fender Deluxe");
    expect(view.rows[0]?.icon).toBe("amp1");
    expect(view.groups[0]).toEqual({
      label: "Your pictures",
      ids: ["u_0123456789abcdef"],
      uploaded: true,
    });
    expect(view.gears.amp).toBe("Amp");
    expect(view.instruments.guitar).toBe("Guitar");
  });
});
