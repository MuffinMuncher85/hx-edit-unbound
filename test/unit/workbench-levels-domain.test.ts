import { describe, expect, it } from "vitest";

import * as levelsIndex from "../../src/domain/workbench/levels";
import {
  WORKBENCH_LEVEL_CEILING,
  WORKBENCH_LEVEL_TRIM,
  workbenchLevelChanges,
  workbenchLevelKey,
  workbenchLevelOffset,
  workbenchLevelPlan,
  workbenchLevelTarget,
  workbenchRound1,
} from "../../src/domain/workbench/levels/levels";
import type { LevelChoice, LevelRow } from "../../src/domain/workbench/levels/levels";

const row = (patch: Partial<LevelRow> = {}): LevelRow => ({ preset: 1, snapshot: 0, lufs: -20, ...patch });
const choice = (patch: Partial<LevelChoice> = {}): LevelChoice => ({ target: "custom", custom: -18, ...patch });

describe("Levels target choice", () => {
  it("exports its constants and rounds to tenths", () => {
    expect(levelsIndex.workbenchRound1).toBe(workbenchRound1);
    expect(WORKBENCH_LEVEL_TRIM).toBe(12);
    expect(WORKBENCH_LEVEL_CEILING).toBe(-1);
    expect(workbenchRound1(1.24)).toBe(1.2);
    expect(workbenchRound1(1.25)).toBe(1.3);
    expect(workbenchRound1(-0.05)).toBe(0);
    expect(Object.is(workbenchRound1(-0.05), 0)).toBe(true);
  });

  it("builds a row key and reads per-row offsets", () => {
    expect(workbenchLevelKey(row())).toBe(":1::0");
    expect(workbenchLevelKey(row({ setlist: 2, preset: 7, name: "Lead", snapshot: 3 }))).toBe("2:7:Lead:3");
    const key = workbenchLevelKey(row({ name: "Clean" }));
    expect(workbenchLevelOffset({ offsets: { [key]: { dB: 2 } } }, row({ name: "Clean" }))).toBe(2);
    expect(workbenchLevelOffset({ offsets: { [key]: {} } }, row({ name: "Clean" }))).toBe(0);
    expect(workbenchLevelOffset({}, row({ name: "Clean" }))).toBe(0);
  });

  it("uses a typed custom target only when it is a finite number", () => {
    expect(workbenchLevelTarget([], choice({ custom: null }))).toEqual({ value: null, why: "type a level" });
    expect(workbenchLevelTarget([], choice({ custom: "" }))).toEqual({ value: null, why: "type a level" });
    expect(workbenchLevelTarget([], choice({ custom: "loud" }))).toEqual({ value: null, why: "type a level" });
    expect(workbenchLevelTarget([], choice({ custom: undefined }))).toEqual({ value: null, why: "type a level" });
    expect(workbenchLevelTarget([], choice({ custom: 0 }))).toEqual({ value: 0, why: "your own level" });
    expect(workbenchLevelTarget([], choice({ custom: "0" }))).toEqual({ value: 0, why: "your own level" });
    expect(workbenchLevelTarget([], choice({ custom: -3.5 }))).toEqual({ value: -3.5, why: "your own level" });
  });

  it("takes the middle of the measured values for the default target", () => {
    const middle = { value: -16, why: "the middle of what you scanned" };
    expect(
      workbenchLevelTarget([row({ lufs: -14 }), row({ lufs: -16 }), row({ lufs: -18 })], choice({ target: "middle" })),
    ).toEqual(middle);
    expect(workbenchLevelTarget([row({ lufs: -14 }), row({ lufs: -16 })], choice({ target: "middle" }))).toEqual({
      value: -15,
      why: "the middle of what you scanned",
    });
    expect(workbenchLevelTarget([row({ lufs: -14.2 }), row({ lufs: -15.2 })], choice({ target: "middle" }))).toEqual({
      value: -14.5,
      why: "the middle of what you scanned",
    });
    expect(workbenchLevelTarget([], choice({ target: "middle" }))).toEqual({
      value: null,
      why: "the middle of what you scanned",
    });
    expect(workbenchLevelTarget([row({ lufs: undefined })], choice({ target: "middle" }))).toEqual({
      value: null,
      why: "the middle of what you scanned",
    });
  });

  it("subtracts a row's offset from its contribution and uses the chosen metric", () => {
    const key = workbenchLevelKey(row({ lufs: -14 }));
    expect(
      workbenchLevelTarget(
        [row({ lufs: -14 }), row({ lufs: -16 })],
        choice({ target: "middle", offsets: { [key]: { dB: 2 } } }),
      ),
    ).toEqual({ value: -17, why: "the middle of what you scanned" });
    expect(
      workbenchLevelTarget(
        [row({ lufs: -20, peak: -8 }), row({ lufs: -20, peak: -10 })],
        choice({ target: "middle", metric: "peak" }),
      ),
    ).toEqual({ value: -9, why: "the middle of what you scanned" });
  });

  it("borrows the loudest snapshot group of another preset", () => {
    const rows = [
      row({ preset: 5, name: "One", lufs: -12, snapshot: 0 }),
      row({ preset: 5, name: "Both", lufs: -15, snapshot: undefined, snapshots: [1, 2, 3] }),
      row({ preset: 6, name: "Other", lufs: -20 }),
    ];
    expect(workbenchLevelTarget(rows, choice({ target: "preset:5" }))).toEqual({
      value: -15,
      why: "as loud as 005 Both",
    });
    const key = workbenchLevelKey(rows[1]!);
    expect(workbenchLevelTarget(rows, choice({ target: "preset:5", offsets: { [key]: { dB: 1.5 } } }))).toEqual({
      value: -16.5,
      why: "as loud as 005 Both",
    });
    expect(workbenchLevelTarget([rows[1]!, rows[0]!], choice({ target: "preset:5" }))).toEqual({
      value: -15,
      why: "as loud as 005 Both",
    });
    expect(workbenchLevelTarget([row({ preset: 5, lufs: -12, snapshot: 0 })], choice({ target: "preset:5" }))).toEqual({
      value: -12,
      why: "as loud as 005 ",
    });
    expect(workbenchLevelTarget(rows, choice({ target: "preset:5", metric: "peak" }))).toEqual({
      value: null,
      why: "the middle of what you scanned",
    });
    expect(workbenchLevelTarget(rows, choice({ target: "preset:99" }))).toEqual({
      value: -15,
      why: "the middle of what you scanned",
    });
    expect(workbenchLevelTarget(rows, choice({ target: "preset:abc" }))).toEqual({
      value: -15,
      why: "the middle of what you scanned",
    });
    const peaks = [row({ preset: 5, name: "Peak", lufs: -30, peak: -8 }), row({ preset: 6, lufs: -18, peak: -12 })];
    expect(workbenchLevelTarget(peaks, choice({ target: "preset:5", metric: "peak" }))).toEqual({
      value: -8,
      why: "as loud as 005 Peak",
    });
  });
});

describe("Levels plan rows", () => {
  it("plans a change, its output and its use flag", () => {
    const plan = workbenchLevelPlan([row({ preset: 1, name: "Clean", lufs: -20, level: 0, peak: -10 })], choice());
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({
      key: ":1:Clean:0",
      now: -20,
      offset: 0,
      after: -18,
      change: 2,
      held: "",
      output: 2,
      use: true,
    });
  });

  it("keeps changes tiny enough to be inaudible at zero", () => {
    expect(workbenchLevelPlan([row({ lufs: -18.4 })], choice())[0]).toMatchObject({ change: 0, use: false });
    expect(workbenchLevelPlan([row({ lufs: -18.6 })], choice())[0]).toMatchObject({ change: 0.6, use: true });
    expect(
      workbenchLevelPlan([row({ lufs: -18.8, varies: 2 })], choice({ target: "custom", custom: -18 }))[0]?.change,
    ).toBe(0);
    expect(workbenchLevelPlan([row({ lufs: -18.8 })], choice())[0]?.change).toBe(0.8);
    expect(workbenchLevelPlan([row({ lufs: -19.2, varies: 2 })], choice())[0]?.change).toBe(1.2);
  });

  it("records why a row is held instead of changed", () => {
    const plan = (rows: LevelRow[], c: LevelChoice = choice()) => workbenchLevelPlan(rows, c)[0];
    expect(plan([row({ note: "already leveled", lufs: -20 })])).toMatchObject({
      held: "already leveled",
      use: false,
    });
    expect(plan([row({ lufs: undefined, note: undefined })])).toMatchObject({
      held: "not measured",
      change: null,
      output: null,
      use: false,
    });
    expect(plan([row({ lufs: -40 })])).toMatchObject({
      change: 22,
      held: `more than ${WORKBENCH_LEVEL_TRIM} dB away: check the sound itself`,
      use: false,
    });
    expect(plan([row({ lufs: -32 })])?.held).toBe("more than 12 dB away: check the sound itself");
    expect(plan([row({ lufs: -30 })])).toMatchObject({ held: "", use: true });
    expect(plan([row({ lufs: -18.6, peak: -0.7 })], choice())).toMatchObject({
      held: "would peak at −0.1 dBFS",
      use: false,
    });
    expect(plan([row({ lufs: -18.6, peak: -0.4 })], choice())).toMatchObject({
      held: "would peak at +0.2 dBFS",
      use: false,
    });
    expect(plan([row({ lufs: -18.6, peak: -0.6 })], choice())).toMatchObject({
      held: "would peak at 0.0 dBFS",
      use: false,
    });
    expect(plan([row({ lufs: -18.6, peak: -2 })], choice())).toMatchObject({ held: "", use: true });
  });

  it("skips presets and rows without an output Level", () => {
    const rows = [
      row({ preset: 1, lufs: -20, level: 0 }),
      row({ preset: 2, lufs: -20, level: 0 }),
      row({ preset: 3, lufs: -20, level: undefined }),
    ];
    const plan = workbenchLevelPlan(rows, choice({ skipped: [2] }));
    expect(plan[0]).toMatchObject({ use: true, output: 2 });
    expect(plan[1]).toMatchObject({ use: false, held: "", output: 2 });
    expect(plan[2]).toMatchObject({ use: true, output: null });
  });

  it("uses the peak metric when asked", () => {
    const plan = workbenchLevelPlan([row({ peak: -20, lufs: -30, level: 0 })], choice({ metric: "peak" }));
    expect(plan[0]).toMatchObject({ now: -20, after: -18, change: 2 });
  });

  it("leaves the target unset for a row whose target cannot be computed", () => {
    const plan = workbenchLevelPlan([row({ lufs: -20 })], choice({ target: "custom", custom: null }));
    expect(plan[0]).toMatchObject({ after: null, change: null, held: "not measured", use: false });
    const offset = workbenchLevelKey(row({ name: "Clean", snapshot: 2 }));
    const offsetPlan = workbenchLevelPlan(
      [row({ name: "Clean", snapshot: 2, lufs: -20, level: -3 })],
      choice({ offsets: { [offset]: { dB: 2 } } }),
    );
    expect(offsetPlan[0]).toMatchObject({ offset: 2, after: -16, change: 4, output: 1 });
  });

  it("groups only the applied changes by preset and snapshot", () => {
    const plan = workbenchLevelPlan(
      [
        row({ preset: 1, snapshot: 0, lufs: -20, level: 0 }),
        row({ preset: 1, snapshot: 1, lufs: -22, level: 0 }),
        row({ preset: 2, snapshot: 0, lufs: -20, level: 0 }),
        row({ preset: 3, snapshot: 0, lufs: -20, level: 0 }),
      ],
      choice({ skipped: [3] }),
    );
    expect(workbenchLevelChanges(plan)).toEqual({
      1: { "0": 2, "1": 4 },
      2: { "0": 2 },
    });
    expect(workbenchLevelChanges(plan.filter((entry) => entry.preset !== 2))).toEqual({
      1: { "0": 2, "1": 4 },
    });
  });
});
