import { describe, expect, it } from "vitest";

import { controlsFor } from "../../src/domain/backend/helix/helixAssign";
import { K_BODY, grid } from "../../src/domain/backend/helix/helixBlob";
import { snapshotValues } from "../../src/domain/backend/helix/helixSnapshots";
import { asMap } from "../../src/domain/backend/helix/wireMsgpack";
import { LiveSessionService } from "../../src/domain/backend/live";
import {
  activeInputs,
  finalOutputs,
  ownOutputBReason,
  scanPreflight,
  snapshotNumbers,
} from "../../src/domain/backend/live/levels/analysis";
import {
  applyRows,
  normalizeUndoRecord,
  parseTrims,
  trimValue,
  undoRows,
} from "../../src/domain/backend/live/levels/plan";
import {
  gainRows,
  installMeasuringRoutes,
  outputGain,
  restoreOutputController,
  setCurrentOutputGain,
  setSnapshotGain,
  snapshotGainPlace,
} from "../../src/domain/backend/live/levels/routing";
import {
  FakeLiveEditor,
  liveCatalog,
  liveDefaults,
  liveEditBuffer,
  liveSymbolEntries,
} from "./fixtures/liveSessionFixture";

function session() {
  return new LiveSessionService(liveCatalog(), {
    editor: new FakeLiveEditor({ blob: liveEditBuffer() }),
    symbolEntries: liveSymbolEntries(),
    defaults: liveDefaults(),
  });
}

function state(blocks: unknown[], topology: string[]) {
  return { blocks, topology } as never;
}

describe("Level analysis", () => {
  it("finds final output A paths and active inputs", () => {
    const input = (dsp: number, id: string, value: number | null) => ({ dsp, id, input: value });
    const output = (dsp: number, value: number | null | undefined) => ({ dsp, id: "outputA", output: value });
    expect(finalOutputs(state([output(0, 1), output(1, 1), input(1, "inputA", 1)], ["A", "A"]))).toEqual([0, 1]);
    expect(finalOutputs(state([output(0, 2), output(1, 1), input(1, "inputA", 1)], ["A", "A"]))).toEqual([1]);
    expect(finalOutputs(state([output(0, undefined), output(1, 1)], ["A", "A"]))).toEqual([]);
    expect(activeInputs(state([input(0, "inputA", 1), input(0, "inputB", 0)], ["A", "A"]))).toEqual([
      { dsp: 0, id: "inputA", route: 1 },
    ]);
    expect(ownOutputBReason(state([], ["AB", "A"]))).toContain("Lane B");
    expect(() => scanPreflight(state([], ["A", "A"]))).toThrow("no final output");
    expect(() => scanPreflight(state([output(0, 1)], ["A", "A"]))).toThrow("no input");
  });

  it("limits snapshot scans to positive counts", () => {
    expect(snapshotNumbers(4, "all")).toEqual([1, 2, 3, 4]);
    expect(snapshotNumbers(4, 2)).toEqual([1, 2]);
    expect(snapshotNumbers(4, 99)).toEqual([1, 2, 3, 4]);
  });
});

describe("Level plan arithmetic", () => {
  it("clamps trims, rejects invalid ones and preserves applied rows", () => {
    expect(trimValue(-20, 3)).toBe(-17);
    expect(trimValue(-20, 12)).toBe(-8);
    expect(trimValue(-20, 12.1)).toBeNull();
    expect(trimValue(-20, Number.NaN)).toBeNull();
    expect(parseTrims({ 1: 2, bad: 3, 2: Number.NaN })).toEqual({ 1: 2 });
  });

  it("updates and reverts measured rows", () => {
    const rows = [
      {
        preset: 3,
        setlist: 0,
        name: "A",
        snapshot: 1,
        snapshots: [1],
        snapName: "R",
        snapNames: ["R"],
        lufs: -20,
        peak: -6,
        level: -3,
        note: "",
      },
    ];
    const applied = applyRows(rows, 3, { 1: 4 });
    expect(applied[0]).toMatchObject({ lufs: -16, peak: -2, level: 1, applied: 4 });
    expect(undoRows(applied, 3)[0]).toMatchObject({ lufs: -20, peak: -6, level: -3 });
    expect(undoRows(applied, 3)[0]?.applied).toBeUndefined();
  });

  it("reads both the old map-shaped and new array-shaped undo records", () => {
    const old = normalizeUndoRecord({
      saved: true,
      when: "2026-01-01T00:00:00",
      presets: [
        {
          preset: { setlist: 0, preset: 3, name: "A" },
          outputs: { "0": { place: 2, added: true, old: [-3, -4], current: -3 } },
        },
      ],
    });
    expect(old?.presets[0]?.outputs[0]).toEqual({
      dsp: 0,
      place: 2,
      added: true,
      old: [-3, -4],
      current: -3,
    });
    expect(normalizeUndoRecord({ presets: "bad" })).toBeNull();
  });
});

describe("Level routing on the live fixture", () => {
  it("routes inputs and final outputs to USB for measurement and reads the gain", () => {
    const live = session();
    const sections = live.sections;
    const inputBody = asMap((grid(sections, 0)[0] as Map<unknown, unknown>).get(K_BODY));
    const outputBody = asMap((grid(sections, 0)[9] as Map<unknown, unknown>).get(K_BODY));
    expect(inputBody?.get(5)).not.toBe(16);
    expect(installMeasuringRoutes(sections, live.state)).toEqual([0]);
    expect(inputBody?.get(5)).toBe(16);
    expect(outputBody?.get(6)).toBe(10);
    expect(outputGain(live.state, 0)).toBeTypeOf("number");
  });

  it("adds snapshot control once and reads the old values", () => {
    const live = session();
    const gain = outputGain(live.state, 0);
    expect(gain).not.toBeNull();
    const count = live.state.snapshots.length;
    const first = snapshotGainPlace(
      live.sections,
      0,
      count,
      gain as number,
      live.catalog.models?.["HD2_AppDSPFlowOutput"]?.params ?? [],
    );
    expect(first.added).toBe(true);
    expect(
      controlsFor(live.sections, 0, 9, live.catalog.models?.["HD2_AppDSPFlowOutput"]?.params ?? []).get(1)?.controller,
    ).toBe(19);
    expect(snapshotValues(live.sections, 0).get(first.place)).toBe(gain);
    const second = snapshotGainPlace(
      live.sections,
      0,
      count,
      gain as number,
      live.catalog.models?.["HD2_AppDSPFlowOutput"]?.params ?? [],
    );
    expect(second).toEqual({ place: first.place, added: false });
    expect(gainRows(live.sections, first.place, count, gain as number)).toHaveLength(count);
    setSnapshotGain(live.sections, 0, first.place, (gain as number) - 2);
    expect(snapshotValues(live.sections, 0).get(first.place)).toBe((gain as number) - 2);
    setCurrentOutputGain(live.sections, 0, -5);
    expect(asMap((grid(live.sections, 0)[9] as Map<unknown, unknown>).get(K_BODY))).toBeTruthy();
    restoreOutputController(live.sections, 0, live.catalog.models?.["HD2_AppDSPFlowOutput"]?.params ?? []);
  });
});
