// The Floor's per-block DSP costs, measured from its own meter (dsp_costs.py). Persistence is injected
// as read/write callbacks over the parsed dsp-costs.json value, so this module stays free of Node I/O.

import { isRecord, type UnknownRecord } from "./catalogRecord";
import { NAM_ENGINES } from "./namCatalog";
import {
  AGREE,
  GIVE_UP,
  LOST_QUIET,
  SETTLE,
  base,
  bounded,
  confirmGap,
  difference,
  firstKey,
  isNam,
  modelsEqual,
  readingOf,
  round1,
  sameFirmware,
  samePreset,
  sameReading,
  storedCosts,
  totalCount,
  type DspCostsFirmware,
  type PathReading,
} from "./dspCostsMath";

export * from "./dspCostsMath";

interface CurrentReading extends PathReading {
  since: number;
}

export interface DspCostsSnapshot {
  costs: Record<string, number>;
  firmware?: UnknownRecord;
}

export interface DspCostsStore {
  read(): unknown;
  write(data: DspCostsSnapshot): void;
}

export interface DspCostsOptions {
  firmware?: DspCostsFirmware | null;
  declared?: Readonly<Record<string, unknown>> | null;
  store?: DspCostsStore;
}

/** Implements the `sortedRecord` helper in the DSP costs module. */
function sortedRecord<T>(record: Record<string, T>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const key of Object.keys(record).sort()) out[key] = record[key] as T;
  return out;
}

export class DspCosts {
  readonly costs: Record<string, number> = {};
  readonly declared: Record<string, number> = {};
  firmware: UnknownRecord | null;
  dropped = false;
  held: [string, number][] = [];

  private readonly store?: DspCostsStore;
  private readonly readings: [CurrentReading | null, CurrentReading | null] = [null, null];
  private readonly settled: [PathReading | null, PathReading | null] = [null, null];
  private readonly dead: [boolean, boolean] = [false, false];
  private quietUntil: number | null = null;
  private heldByModel: Record<string, number> = {};

  /** Initializes the DspCosts instance and its dependencies. */
  constructor(options: DspCostsOptions = {}) {
    this.store = options.store;
    for (const [key, value] of Object.entries(options.declared ?? {})) {
      if (NAM_ENGINES.includes(key) && typeof value === "number") this.declared[key] = value;
    }
    this.firmware = options.firmware ?? null;
    const { costs, was, stale } = this.readStored();
    for (const [key, value] of Object.entries(costs)) this.costs[key] = value;
    this.adoptFirmware(was, stale);
  }

  /** Reads the stored DSP costs and firmware stamp. */
  private readStored(): { costs: Record<string, number>; was: unknown; stale: boolean } {
    if (!this.store) return { costs: {}, was: null, stale: false };
    try {
      const data = this.store.read();
      if (!isRecord(data)) return { costs: {}, was: null, stale: false };
      const found = data.costs;
      if (!isRecord(found)) return { costs: {}, was: data.firmware, stale: false };
      const costs = storedCosts(found);
      return { costs, was: data.firmware, stale: Object.keys(costs).length < Object.keys(found).length };
    } catch {
      return { costs: {}, was: null, stale: false };
    }
  }

  /** Implements the `adoptFirmware` helper in the DSP costs module. */
  private adoptFirmware(was: unknown, stale: boolean): void {
    if (this.firmware === null) {
      this.firmware = isRecord(was) ? was : null;
    } else if (isRecord(was) && !sameFirmware(was, this.firmware) && Object.keys(this.costs).length > 0) {
      for (const key of Object.keys(this.costs)) delete this.costs[key];
      this.dropped = true;
      this.save();
    }
    if (stale && !this.dropped) this.save();
  }

  /** Implements the `costOf` helper in the DSP costs module. */
  costOf(key: unknown): number | null {
    const symbol = base(key);
    if (isNam(key)) return this.declared[symbol] ?? null;
    return Object.prototype.hasOwnProperty.call(this.costs, symbol) ? (this.costs[symbol] ?? null) : null;
  }

  /** Implements the `observe` helper in the DSP costs module. */
  observe(state: unknown, dsp: unknown, now: number): [string, number][] {
    const found: [string, number][] = [];
    this.held = [];
    const quiet = this.quietUntil !== null && now < this.quietUntil;
    for (const index of [0, 1] as const) {
      const reading = readingOf(state, dsp, index);
      const last = this.readings[index];
      this.updateDead(index, reading, last);
      if (quiet || this.dead[index] || reading.used === null) {
        this.readings[index] = quiet ? null : { ...reading, since: now };
        this.settled[index] = null;
        continue;
      }
      const current = this.updateCurrent(index, reading, now);
      const before = this.settled[index];
      if (before !== null && sameReading(before, reading)) continue;
      this.handleMeasurement(index, this.measure(before, reading), current, reading, now, found);
    }
    const kept = this.keep(found);
    if (kept.length > 0) this.save();
    return kept;
  }

  /** Updates the dead. */
  private updateDead(index: 0 | 1, reading: PathReading, last: CurrentReading | null): void {
    if (reading.used === null || reading.chain === 0 || reading.used > 0) this.dead[index] = false;
    if (reading.used === 0 && reading.chain > 0 && last !== null && (last.used ?? 0) > 0) this.dead[index] = true;
  }

  /** Updates the current. */
  private updateCurrent(index: 0 | 1, reading: PathReading, now: number): CurrentReading {
    const current = this.readings[index];
    if (current !== null && sameReading(current, reading)) return current;
    const updated = { ...reading, since: now };
    this.readings[index] = updated;
    return updated;
  }

  /** Handles the measurement. */
  private handleMeasurement(
    index: 0 | 1,
    measured: "same" | "wait" | [string, number] | null,
    current: CurrentReading,
    reading: PathReading,
    now: number,
    found: [string, number][],
  ): void {
    if (measured === "same") {
      this.settled[index] = reading;
      return;
    }
    if (measured === "wait") {
      if (now - current.since >= GIVE_UP) this.settled[index] = reading;
      return;
    }
    if (measured !== null) {
      this.settled[index] = reading;
      found.push(measured);
      return;
    }
    if (now - current.since >= SETTLE) this.settled[index] = reading;
  }

  /** Implements the `measure` operation. */
  private measure(before: PathReading | null, after: PathReading): "same" | "wait" | [string, number] | null {
    if (before === null || before.preset === null || !samePreset(before.preset, after.preset)) return null;
    if (before.used === null || after.used === null) return null;
    const [added, removed] = difference(before.models, after.models);
    const change = round1(after.used - before.used);
    const addedCount = totalCount(added);
    const removedCount = totalCount(removed);
    if (addedCount + removedCount === 0) {
      return change === 0 && !modelsEqual(before.models, after.models) ? "same" : null;
    }
    if (change === 0) return "wait";
    if (addedCount === 1 && removedCount === 0 && change > 0) {
      return bounded(firstKey(added), change, after.used, before.chain > 0);
    }
    if (removedCount === 1 && addedCount === 0 && change < 0) {
      return bounded(firstKey(removed), -change, before.used, before.chain > 0);
    }
    if (addedCount === 1 && removedCount === 1) {
      const oldCost = this.costOf(firstKey(removed));
      if (oldCost !== null) return bounded(firstKey(added), round1(oldCost + change), after.used, after.chain > 1);
    }
    return null;
  }

  /** Implements the `keep` helper in the DSP costs module. */
  private keep(found: [string, number][]): [string, number][] {
    const kept: [string, number][] = [];
    for (const [model, cost] of found) {
      if (isNam(model)) continue;
      const known = this.costOf(model);
      const held = this.heldByModel[model];
      delete this.heldByModel[model];
      if (
        known === null ||
        Math.abs(cost - known) <= confirmGap(known) ||
        (held !== undefined && Math.abs(cost - held) <= AGREE)
      ) {
        this.costs[model] = cost;
        kept.push([model, cost]);
      } else {
        this.heldByModel[model] = cost;
        this.held.push([model, cost]);
      }
    }
    return kept;
  }

  /** Implements the `lost` helper in the DSP costs module. */
  lost(now: number): void {
    this.quietUntil = now + LOST_QUIET;
    this.readings[0] = null;
    this.readings[1] = null;
    this.settled[0] = null;
    this.settled[1] = null;
  }

  /** Implements the `save` operation. */
  private save(): void {
    if (!this.store) return;
    const data: DspCostsSnapshot = { costs: sortedRecord(this.costs) };
    if (this.firmware && Object.keys(this.firmware).length > 0) data.firmware = sortedRecord(this.firmware);
    try {
      this.store.write(data);
    } catch {
      // Persistence failures must not interrupt live DSP measurement.
    }
  }
}
