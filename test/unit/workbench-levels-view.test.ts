import { describe, expect, it } from "vitest";

import {
  levelChoice,
  levelEstimate,
  levelPlan,
  levelRangePresets,
  levelReady,
  levelSignal,
  levelUnit,
} from "../../src/renderer/workbench/services/LevelsServiceCalc";
import { DEFAULT_PREFS, PER_PRESET, PER_SNAPSHOT } from "../../src/renderer/workbench/services/LevelsServiceTypes";
import type {
  LevelPlanRow,
  LevelPrefs,
  LevelRow,
  LevelingState,
} from "../../src/renderer/workbench/services/LevelsTypes";
import { buildLevelsModel, LEVELS_WHAT, signed1 } from "../../src/renderer/workbench/services/LevelsViewModel";
import { buildLevelAxis } from "../../src/renderer/workbench/services/LevelsViewAxis";
import type { LevelsModelInput } from "../../src/renderer/workbench/services/LevelsViewModelTypes";
import { levelRowModel } from "../../src/renderer/workbench/services/LevelsViewRows";
import { buildDescriptors } from "../../src/renderer/workbench/services/LevelsViewDescriptors";
import { buildGroups } from "../../src/renderer/workbench/services/LevelsViewGroups";

const prefs: LevelPrefs = {
  metric: "lufs",
  target: "custom",
  custom: -18,
  snapshots: "all",
  signal: "g1",
  offsets: {},
};

const rows: LevelRow[] = [
  { setlist: 0, preset: 1, name: "Clean", snapshot: 0, snapName: "Rhythm", lufs: -20, peak: -8, level: 0 },
  { setlist: 0, preset: 1, name: "Clean", snapshot: 1, snapshots: [1, 2], lufs: -22, level: -3 },
  { setlist: 0, preset: 2, name: "Lead", snapshot: 0, lufs: -14, level: -5 },
];

function leveling(patch: Partial<LevelingState> = {}): LevelingState {
  return { rows, guitars: [{ id: "g1", name: "Strat" }], nam: true, ...patch };
}

function input(patch: Partial<LevelsModelInput> = {}): LevelsModelInput {
  return {
    full: true,
    leveling: leveling(),
    levelText: "",
    levelBusy: false,
    prefs,
    scope: "current",
    from: null,
    to: null,
    presets: [1, 2],
    skipped: new Set<number>(),
    ready: true,
    signal: "g1",
    unit: "LUFS",
    running: null,
    estimate: (count) => "about " + count,
    stateSetlist: 0,
    number3: (n) => String(n).padStart(3, "0"),
    setlistName: (index) => "Setlist " + index,
    ...patch,
  };
}

function planRow(patch: Partial<LevelPlanRow>): LevelPlanRow {
  return {
    preset: 1,
    snapshot: 0,
    key: ":1::0",
    now: -20,
    offset: 0,
    after: -18,
    change: 2,
    held: "",
    output: 2,
    use: true,
    level: 0,
    ...patch,
  };
}

describe("levels calculations", () => {
  it("builds the choice from prefs and skipped presets", () => {
    expect(levelChoice(prefs, new Set([1, 3]))).toEqual({ ...prefs, skipped: [1, 3] });
    expect(DEFAULT_PREFS).toEqual({
      metric: "lufs",
      target: "middle",
      custom: null,
      snapshots: "all",
      signal: "",
      offsets: {},
    });
    expect(PER_PRESET).toBe(4);
    expect(PER_SNAPSHOT).toEqual([7, 12]);
    expect(levelPlan(null, prefs)).toEqual([]);
    expect(levelPlan(leveling(), prefs).map((row) => row.preset)).toEqual([1, 1, 2]);
  });

  it("picks a usable signal and reports whether it is ready", () => {
    const withGuitars = {
      guitars: [
        { id: "g1", name: "Strat" },
        { id: "g2", name: "Les Paul" },
      ],
    };
    expect(levelSignal(null, { ...prefs, signal: "g1" })).toBe("");
    expect(levelSignal({ ...withGuitars, nam: true }, { ...prefs, signal: "nam" })).toBe("nam");
    expect(levelSignal({ ...withGuitars, nam: false }, { ...prefs, signal: "nam" })).toBe("g2");
    expect(levelSignal({ ...withGuitars, nam: false }, { ...prefs, signal: "g2" })).toBe("g2");
    expect(levelSignal({ ...withGuitars, lastGuitar: "g1" }, { ...prefs, signal: "gone" })).toBe("g1");
    expect(levelSignal(withGuitars, { ...prefs, signal: "gone" })).toBe("g2");
    expect(levelSignal({ guitars: [], nam: true }, { ...prefs, signal: "" })).toBe("nam");
    expect(levelSignal({ guitars: [] }, { ...prefs, signal: "" })).toBe("");
    expect(levelReady(null, "nam")).toBe(false);
    expect(levelReady({ nam: true }, "nam")).toBe(true);
    expect(levelReady({ guitars: [] }, "nam")).toBe(false);
    expect(levelReady({ guitars: [{ id: "g1", name: "Strat" }] }, "g1")).toBe(true);
    expect(levelReady({ guitars: [] }, "g1")).toBe(false);
    expect(levelUnit({ ...prefs, metric: "peak" })).toBe("dBFS");
    expect(levelUnit(prefs)).toBe("LUFS");
    expect(levelRangePresets("current", 1, 2, true)).toEqual([]);
    expect(levelRangePresets("range", 1, 2, false)).toEqual([]);
    expect(levelRangePresets("range", 1.5, 2, true)).toEqual([]);
    expect(levelRangePresets("range", 2, 1, true)).toEqual([1, 2]);
    expect(levelRangePresets("range", 1, 3, true)).toEqual([1, 2, 3]);
    expect(levelRangePresets("range", -5, 2, true)).toEqual([0, 1, 2]);
    expect(levelRangePresets("range", 120, 300, true)).toEqual([120, 121, 122, 123, 124, 125, 126, 127]);
  });

  it("estimates scan time in the wording the button uses", () => {
    expect(levelEstimate(prefs, 0)).toBe("About 5 s");
    expect(levelEstimate({ ...prefs, snapshots: "4" }, 1)).toBe("About 30 s to 50 s");
    expect(levelEstimate(prefs, 2)).toBe("About 2 to 3½ min");
    expect(levelEstimate(prefs, 3)).toBe("About 3 to 5 min");
    expect(levelEstimate(prefs, 20)).toBe("About 20 to 33 min");
  });
});

describe("levels descriptors", () => {
  it("describes a ready scan with a guitar and presets", () => {
    const model = buildLevelsModel(input());
    expect(model).toMatchObject({
      full: true,
      message: "",
      ready: true,
      running: null,
      namAvailable: true,
      signal: "g1",
      recordLabel: "Record again…",
      recordPrimary: false,
      recordDisabled: false,
      recordHidden: false,
      removeVisible: true,
      removeDisabled: false,
      scanLabel: "Scan again",
      scanDisabled: false,
      scanTitle: "Measure the chosen presets and snapshots. Nothing changes until you Apply.",
      cancelVisible: false,
      emptyTitle: "Nothing measured yet",
      targetValue: "custom",
      custom: "-18",
      customVisible: true,
      metric: "lufs",
      snapshots: "all",
      scope: "current",
      rangeFrom: "",
      rangeTo: "",
      rangeHidden: true,
      setlistLabel: "in Setlist 0",
      empty: false,
      levelsWhat: LEVELS_WHAT,
    });
    expect(model.progress).toEqual({ text: "about 2 for 2 presets.", hint: true });
    expect(model.applyLabel).toBe("Apply 3 changes to 2 presets");
    expect(model.applyDisabled).toBe(false);
    expect(model.applyTitle).toContain("Set each output Level as shown.");
    expect(model.undoLabel).toBe("Undo last Apply");
    expect(model.undoDisabled).toBe(true);
    expect(model.targetOptions).toEqual([
      { value: "middle", label: "The middle of the scan" },
      { value: "preset:1", label: "As loud as 001 Clean" },
      { value: "preset:2", label: "As loud as 002 Lead" },
      { value: "custom", label: "My own level" },
    ]);
    expect(model.axis).toMatchObject({ title: "your own level", targetLeft: expect.any(Number) });
    expect(model.groups).toHaveLength(2);
  });

  it("describes a first scan without a guitar", () => {
    const model = buildLevelsModel(
      input({
        leveling: leveling({ rows: [], guitars: [], nam: false }),
        signal: "",
        ready: false,
        presets: [5],
        estimate: () => "about 1",
      }),
    );
    expect(model).toMatchObject({
      recordLabel: "Record my guitar…",
      recordPrimary: true,
      signal: "",
      scanLabel: "Scan",
      scanDisabled: true,
      scanTitle: "First, record your guitar: 10 seconds of normal playing.",
      namAvailable: false,
    });
    expect(model.progress).toEqual({
      text: "First, record your guitar: 10 seconds of normal playing.",
      hint: true,
    });
    expect(model.applyLabel).toBe("Apply");
    expect(model.applyDisabled).toBe(true);
    expect(model.empty).toBe(true);
    expect(model.groups).toEqual([]);
    expect(model.targetValue).toBe("custom");
    expect((model.axis as { title: string }).title).toBe("your own level");
    expect((model.axis as { targetLeft: unknown }).targetLeft).toEqual(expect.any(Number));
  });

  it("describes a running scan and apply with undo and skipped rows", () => {
    const model = buildLevelsModel(
      input({
        leveling: leveling({
          running: "scan",
          progress: "Measuring",
          fraction: 0.456,
          undo: { presets: [1, 2], saved: true },
          skipped: { 1: [3, 4] },
          leveled: { "0:1:Clean": { when: "2026-01-02T03:04:05.000Z", with: "Strat" } },
          current: { preset: { preset: 1 } },
        }),
        running: "scan",
        presets: [1],
        skipped: new Set([2]),
      }),
    );
    expect(model).toMatchObject({
      running: "scan",
      recordDisabled: true,
      removeDisabled: true,
      scanDisabled: true,
      cancelVisible: true,
      emptyTitle: "Scanning…",
      applyDisabled: true,
      undoDisabled: true,
      undoLabel: "Undo last Apply (001, 002, saved)",
    });
    expect(model.progress).toEqual({ text: "Measuring", fraction: 46 });
    expect(model.applyLabel).toBe("Apply 2 changes");
    expect(model.groups).toHaveLength(2);
    const first = (model.groups as Array<Record<string, unknown>>)[0];
    expect(first).toMatchObject({
      number: 1,
      numText: "001",
      name: "Clean",
      current: true,
      skipped: false,
      canSkip: true,
      skipLabel: "Skip",
      notScanned: "Not scanned: snapshots 3, 4. Choose All in use to include them.",
    });
    expect(String(first?.lastLeveledText)).toContain("last leveled");
    expect(String(first?.lastLeveledText)).toContain("with Strat");
    const second = (model.groups as Array<Record<string, unknown>>)[1];
    expect(second).toMatchObject({
      number: 2,
      name: "Lead",
      current: false,
      skipped: true,
      canSkip: true,
      skipLabel: "Include",
      notScanned: "",
    });
  });

  it("adjusts labels for one change, one preset, a NAM signal, custom text and a range", () => {
    const single = buildLevelsModel(
      input({
        leveling: leveling({
          rows: [rows[0]!],
          skipped: { 1: [3] },
          current: {},
          undo: { presets: [3] },
        }),
        prefs: { ...prefs, target: "middle", custom: null, snapshots: "8" },
        scope: "range",
        from: 2,
        to: 8,
        presets: [3],
        signal: "nam",
        ready: false,
        levelBusy: true,
        stateSetlist: null,
      }),
    );
    expect(single).toMatchObject({
      recordHidden: true,
      recordLabel: "Record my guitar…",
      recordDisabled: true,
      removeVisible: false,
      applyLabel: "Apply",
      applyDisabled: true,
      undoLabel: "Undo last Apply (003)",
      custom: "",
      customVisible: false,
      targetValue: "middle",
      rangeFrom: 2,
      rangeTo: 8,
      rangeHidden: false,
      setlistLabel: "",
      scanTitle: "First, record your guitar: 10 seconds of normal playing.",
      progress: { text: "First, record your guitar: 10 seconds of normal playing.", hint: true },
    });
    expect(single.undoDisabled).toBe(true);
    const withChange = buildLevelsModel(
      input({
        leveling: leveling({ rows: [rows[0]!], skipped: {} }),
        presets: [1],
      }),
    );
    expect(withChange.applyLabel).toBe("Apply 1 change");
    const groups = single.groups as Array<Record<string, unknown>>;
    expect(groups[0]).toMatchObject({
      canSkip: false,
      notScanned: "Not scanned: snapshot 3. Choose All in use to include it.",
    });
  });

  it("uses the run progress fraction only when it is finite", () => {
    const model = buildLevelsModel(
      input({ leveling: leveling({ running: "apply", progress: "", fraction: Number.NaN }), running: "apply" }),
    );
    expect(model.progress).toEqual({ text: "", fraction: null });
    const clamped = buildLevelsModel(
      input({ leveling: leveling({ running: "guitar", progress: "", fraction: 2 }), running: "guitar" }),
    );
    expect(clamped.progress).toEqual({ text: "", fraction: 100 });
    expect(clamped.cancelVisible).toBe(true);
  });

  it("shows a waiting model until the session opens", () => {
    expect(buildLevelsModel(input({ leveling: null, levelText: "", full: false }))).toEqual({
      waiting: "Opening Levels…",
      full: false,
    });
    expect(buildLevelsModel(input({ leveling: null, levelText: "Loading", full: true }))).toEqual({
      waiting: "Loading",
      full: true,
    });
  });

  it("shows the single-snapshot and varying labels with the target tick", () => {
    const model = buildLevelsModel(
      input({
        leveling: leveling({
          rows: [
            { preset: 1, snapshot: 0, snapName: "Lead", lufs: -20, level: 0, varies: 1.25 },
            { preset: 1, snapshot: 0, snapshots: [0, 2], lufs: -20, level: 0, note: "held for now" },
          ],
          current: {},
          skipped: {},
        }),
        prefs: { ...prefs, target: "custom", custom: -18, metric: "peak" },
        unit: "dBFS",
        presets: [1],
      }),
    );
    const group = (model.groups as Array<Record<string, unknown>>)[0];
    const groupRows = group?.rows as Array<Record<string, unknown>>;
    expect(groupRows[0]).toMatchObject({
      labelMain: "Lead",
      labelSmall: " · varies ±1.3",
      labelTitle: "Its loudness moves on its own: measured several times, the middle reading counts.",
    });
    expect(groupRows[1]).toMatchObject({ labelMain: "Snapshots 0, 2" });
    expect(groupRows[1]?.changeText).toBe("held for now");
    expect(Array.isArray((model.axis as { ticks: unknown[] }).ticks)).toBe(true);
    expect((model.axis as { ticks: Array<{ target?: boolean }> }).ticks.some((tick) => tick.target)).toBe(true);
  });
});

describe("level row and axis helpers", () => {
  it("formats signed values", () => {
    expect(signed1(null)).toBe("—");
    expect(signed1(undefined)).toBe("—");
    expect(signed1(0)).toBe("0.0");
    expect(signed1(2)).toBe("+2.0");
    expect(signed1(-1.25)).toBe("−1.3");
  });

  it("labels each kind of row and its bar", () => {
    const scale = { target: -18, x: (v: number) => v + 100 };
    const up = levelRowModel(planRow({}), scale, null, new Set(), "LUFS");
    expect(up).toMatchObject({
      kind: "up",
      off: false,
      labelMain: "Snapshot 0",
      bar: { left: 80, width: 2 },
      nowLeft: 80,
      afterLeft: 82,
      trackTitle: "Now -20.0 LUFS, target -18.0",
      measured: "-20.0",
      changeText: "+2.0 dB",
      changeSmall: " → +2.0",
      changeTitle: "The output block's Level in HX Edit: 0.0 → +2.0 dB",
      offset: 0,
      offsetText: "",
      offsetDisabled: false,
    });
    expect(levelRowModel(planRow({ change: -2, after: -20 }), scale, null, new Set(), "LUFS").kind).toBe("dn");
    expect(levelRowModel(planRow({ change: 0, after: -20 }), scale, null, new Set(), "LUFS").kind).toBe("same");
    expect(levelRowModel(planRow({ change: null, after: null }), scale, null, new Set(), "LUFS")).toMatchObject({
      kind: "same",
      bar: null,
      afterLeft: null,
      trackTitle: "",
    });
    expect(
      levelRowModel(planRow({ held: "not measured", change: null, now: undefined }), scale, null, new Set(), "LUFS"),
    ).toMatchObject({
      kind: "held",
      changeText: "not measured",
      changeSmall: "",
      changeTitle: "not measured",
      measured: "—",
      offsetDisabled: true,
    });
    expect(levelRowModel(planRow({ held: "", change: 0 }), scale, null, new Set(), "LUFS").changeText).toBe(
      "on target",
    );
    expect(
      levelRowModel(planRow({ level: undefined, change: 2, output: null }), scale, null, new Set(), "LUFS"),
    ).toMatchObject({
      changeSmall: "",
      changeTitle: "The output block's Level in HX Edit: +2.0 dB",
    });
    expect(
      levelRowModel(planRow({ level: undefined, change: 2, output: null }), scale, null, new Set(), "LUFS").bar,
    ).toEqual({ left: 80, width: 2 });
    expect(
      levelRowModel(planRow({ offset: 2, now: undefined, change: null }), scale, "scan", new Set([1]), "LUFS"),
    ).toMatchObject({ off: true, offsetText: "+2", offsetDisabled: true });
    expect(levelRowModel(planRow({ offset: -1.5 }), scale, null, new Set(), "LUFS").offsetText).toBe("−1.5");
  });

  it("builds the target axis from rows and an explicit target", () => {
    const axis = buildLevelAxis(input(), rows, { value: -18 });
    expect(axis.options.map(([value]) => value)).toEqual(["middle", "preset:1", "preset:2", "custom"]);
    expect(axis.ticks).toHaveLength(6);
    expect(axis.ticks[5]).toEqual({ text: "Target -18.0 LUFS", left: axis.scale.x(-18), target: true });
    expect(axis.scale.x(-100)).toBe(0);
    expect(axis.scale.x(100)).toBe(100);
    const empty = buildLevelAxis(input(), [], { value: null });
    expect(empty.options.map(([value]) => value)).toEqual(["middle", "custom"]);
    expect(empty.ticks).toHaveLength(5);
    const average = buildLevelAxis(input(), [{ preset: 1, snapshot: 0, lufs: -12 }], { value: null });
    expect(average.ticks[0]?.text).toBe("-22");
    const blank = buildLevelAxis(input(), [{ preset: 1, snapshot: 0 }], { value: null });
    expect(blank.ticks[0]?.text).toBe("-24");
  });

  it("builds descriptors and groups directly", () => {
    const levelingState = leveling({ rows: rows, guitars: [] });
    const model = buildLevelsModel(input({ leveling: levelingState, ready: false, signal: "" }));
    const plan = levelPlan(levelingState, prefs);
    expect(buildDescriptors(input({ leveling: levelingState, ready: false, signal: "" }), levelingState, plan)).toEqual(
      expect.objectContaining({ recordPrimary: true, scanLabel: "Scan again" }),
    );
    const axis = buildLevelAxis(input(), rows, { value: -18 });
    const groups = buildGroups(
      input({ leveling: levelingState, ready: false, signal: "" }),
      levelingState,
      plan,
      rows,
      { preset: 1 },
      axis.scale,
      null,
    );
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ current: true, canSkip: true });
    expect(model.signal).toBe("");
  });
});
