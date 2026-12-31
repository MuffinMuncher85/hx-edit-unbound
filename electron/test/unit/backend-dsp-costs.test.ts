import { describe, expect, it } from "vitest";

import {
  base,
  bounded,
  confirmGap,
  declaredOf,
  deviceLost,
  difference,
  DspCosts,
  firmwareOf,
  isNam,
  round1,
  type DspCostsSnapshot,
  type DspCostsStore,
  type ModelCounts,
} from "../../src/domain/backend/catalog";

class MemoryStore implements DspCostsStore {
  data: unknown;
  readonly writes: DspCostsSnapshot[] = [];

  constructor(data: unknown = null) {
    this.data = data;
  }

  read(): unknown {
    return this.data;
  }

  write(data: DspCostsSnapshot): void {
    this.writes.push(data);
    this.data = data;
  }
}

function chain(blocks: [string, string][]): Record<string, unknown> {
  return {
    preset: { setlist: 0, number: 0 },
    blocks: blocks.map(([id, model]) => ({ id, dsp: 0, model })),
  };
}

function meter(used: number): { used: number }[] {
  return [{ used }];
}

function counts(entries: [string, number][]): ModelCounts {
  return new Map(entries);
}

describe("DSP cost helpers", () => {
  it("matches Python rounding to one decimal", () => {
    const cases: [number, number][] = [
      [0.25, 0.2],
      [0.35, 0.3],
      [0.45, 0.5],
      [0.55, 0.6],
      [1.25, 1.2],
      [1.35, 1.4],
      [1.45, 1.4],
      [2.675, 2.7],
      [-0.25, -0.2],
      [-0.35, -0.3],
      [-0.45, -0.5],
      [2.05, 2],
    ];
    for (const [value, expected] of cases) expect(round1(value)).toBe(expected);
  });

  it("confirms gaps, bounded costs and model keys", () => {
    expect(confirmGap(10)).toBe(2);
    expect(confirmGap(20)).toBe(3);
    expect(confirmGap(5)).toBe(2);
    expect(bounded("HD2_Amp", 5, 10, false)).toEqual(["HD2_Amp", 5]);
    expect(bounded("HD2_Amp", 10, 10, false)).toEqual(["HD2_Amp", 10]);
    expect(bounded("HD2_Amp", 10, 10, true)).toBeNull();
    expect(bounded("HD2_Amp", 0, 10, false)).toBeNull();
    expect(bounded("HD2_Amp", 76, 100, false)).toBeNull();
    expect(bounded("HD2_Amp", 11, 10, false)).toBeNull();
    expect(base("HD2_Amp#capture")).toBe("HD2_Amp");
    expect(isNam("HD2_AmpNAMLite#capture")).toBe(true);
    expect(isNam("HD2_Amp")).toBe(false);
  });

  it("subtracts model counts and pairs capture-id twins like Counter", () => {
    const [added, removed] = difference(counts([["HD2_Amp", 1]]), counts([["HD2_Amp#cap1", 1]]));
    expect([...added]).toEqual([]);
    expect([...removed]).toEqual([]);
    const [added2, removed2] = difference(
      counts([
        ["HD2_Amp", 1],
        ["HD2_Delay", 1],
      ]),
      counts([
        ["HD2_Amp", 1],
        ["HD2_Delay", 2],
      ]),
    );
    expect([...added2]).toEqual([["HD2_Delay", 1]]);
    expect([...removed2]).toEqual([]);
  });

  it("reads firmware identity, declared NAM costs and device-lost messages", () => {
    expect(declaredOf({ declared: { HD2_AmpNAMLite: 32.5 } })).toEqual({ HD2_AmpNAMLite: 32.5 });
    expect(declaredOf(null)).toEqual({});
    expect(firmwareOf({ source: "floor", nam_cost: 36, pedal: false, pedal_cost: 7.5 })).toEqual({
      namCost: 36,
      pedal: false,
      pedalCost: null,
    });
    expect(firmwareOf({ source: "other" })).toBeNull();
    expect(deviceLost({ type: "toneTrace", error: "write failed (-8212)" })).toBe(true);
    expect(deviceLost({ type: "toneTrace", error: "write failed (-1234)" })).toBe(false);
    expect(deviceLost({ type: "automaticSlotStatus", state: "disconnected" })).toBe(true);
    expect(deviceLost({ type: "dspMeter", event: "read-failed" })).toBe(true);
    expect(deviceLost({ type: "dspMeter", event: "read" })).toBe(false);
  });
});

describe("DspCosts measurement state machine", () => {
  it("measures an added and a removed block from the meter", () => {
    const store = new MemoryStore();
    const costs = new DspCosts({ store });
    const base = chain([["block1", "HD2_AmpTest"]]);
    const both = chain([
      ["block1", "HD2_AmpTest"],
      ["block2", "HD2_DelayTest"],
    ]);
    expect(costs.observe(base, meter(10), 0)).toEqual([]);
    expect(costs.observe(base, meter(10), 5)).toEqual([]);
    expect(costs.observe(both, meter(15), 6)).toEqual([["HD2_DelayTest", 5]]);
    expect(costs.costs).toEqual({ HD2_DelayTest: 5 });
    expect(costs.observe(base, meter(10), 7)).toEqual([["HD2_DelayTest", 5]]);
    expect(costs.observe(both, meter(15), 8)).toEqual([["HD2_DelayTest", 5]]);
    expect(store.writes).toHaveLength(3);
  });

  it("holds a far-off figure until a second measurement agrees", () => {
    const store = new MemoryStore({ costs: { HD2_AmpTest: 10 } });
    const costs = new DspCosts({ store });
    const base = chain([["block1", "HD2_OtherTest"]]);
    const both = chain([
      ["block1", "HD2_OtherTest"],
      ["block2", "HD2_AmpTest"],
    ]);
    expect(costs.observe(base, meter(10), 0)).toEqual([]);
    expect(costs.observe(base, meter(10), 5)).toEqual([]);
    expect(costs.observe(both, meter(25), 6)).toEqual([]);
    expect(costs.held).toEqual([["HD2_AmpTest", 15]]);
    expect(costs.costs).toEqual({ HD2_AmpTest: 10 });
    expect(costs.observe(base, meter(10), 7)).toEqual([["HD2_AmpTest", 15]]);
    expect(costs.held).toEqual([]);
    expect(costs.costs).toEqual({ HD2_AmpTest: 15 });
    expect(store.writes).toHaveLength(1);
  });

  it("ignores a dead meter and starts afresh after it recovers", () => {
    const costs = new DspCosts();
    const base = chain([["block1", "HD2_AmpTest"]]);
    const both = chain([
      ["block1", "HD2_AmpTest"],
      ["block2", "HD2_DelayTest"],
    ]);
    expect(costs.observe(base, meter(10), 0)).toEqual([]);
    expect(costs.observe(base, meter(10), 5)).toEqual([]);
    expect(costs.observe(base, meter(0), 6)).toEqual([]);
    expect(costs.observe(base, meter(10), 7)).toEqual([]);
    expect(costs.observe(base, meter(10), 12)).toEqual([]);
    expect(costs.observe(both, meter(15), 13)).toEqual([["HD2_DelayTest", 5]]);
  });

  it("stays quiet after lost() and then measures again", () => {
    const costs = new DspCosts();
    const base = chain([["block1", "HD2_AmpTest"]]);
    const both = chain([
      ["block1", "HD2_AmpTest"],
      ["block2", "HD2_DelayTest"],
    ]);
    expect(costs.observe(base, meter(10), 0)).toEqual([]);
    expect(costs.observe(base, meter(10), 5)).toEqual([]);
    costs.lost(6);
    expect(costs.observe(both, meter(15), 7)).toEqual([]);
    expect(costs.costs).toEqual({});
    expect(costs.observe(both, meter(15), 36)).toEqual([]);
    expect(costs.observe(both, meter(15), 41)).toEqual([]);
    expect(costs.observe(base, meter(10), 42)).toEqual([["HD2_DelayTest", 5]]);
  });

  it("loads valid costs, drops NAM/capture/bad entries and saves the cleaned file", () => {
    const store = new MemoryStore({
      costs: {
        HD2_AmpTest: 5,
        HD2_AmpNAMLite: 40,
        "HD2_AmpTest#cap": 6,
        "!!bad": 7,
        HD2_TooBig: 100,
        HD2_Bool: true,
      },
    });
    const costs = new DspCosts({ store });
    expect(costs.costs).toEqual({ HD2_AmpTest: 5 });
    expect(store.writes).toEqual([{ costs: { HD2_AmpTest: 5 } }]);
    expect(costs.costOf("HD2_AmpTest#cap")).toBe(5);
  });

  it("drops stored costs measured on another firmware", () => {
    const store = new MemoryStore({
      costs: { HD2_AmpTest: 5 },
      firmware: { namCost: 36, pedal: true, pedalCost: 7.5 },
    });
    const firmware = firmwareOf({ source: "floor", nam_cost: 36, pedal: false, pedal_cost: 7.5 });
    const costs = new DspCosts({ store, firmware });
    expect(costs.dropped).toBe(true);
    expect(costs.costs).toEqual({});
    expect(store.writes).toHaveLength(1);
    expect(store.writes[0]?.firmware).toEqual({ namCost: 36, pedal: false, pedalCost: null });
  });

  it("uses the firmware declared NAM costs and keeps declared keys exact", () => {
    const costs = new DspCosts({ declared: { HD2_AmpNAMLite: 32.5, "HD2_AmpNAMLite#cap": 99, Other: 5 } });
    expect(costs.declared).toEqual({ HD2_AmpNAMLite: 32.5 });
    expect(costs.costOf("HD2_AmpNAMLite#cap")).toBe(32.5);
    expect(costs.costOf("HD2_AmpNAMPedal")).toBeNull();
  });

  it("treats an unreadable store as an empty cost table", () => {
    const store = new MemoryStore("not-json");
    store.read = () => {
      throw new Error("disk gone");
    };
    const costs = new DspCosts({ store });
    expect(costs.costs).toEqual({});
    expect(store.writes).toEqual([]);
  });
});
