// Pure Levels planning: target, per-row changes, held rows and the Apply payload.

export const WORKBENCH_LEVEL_TRIM = 12;
export const WORKBENCH_LEVEL_CEILING = -1;

export interface LevelRow {
  setlist?: number | string;
  preset: number;
  name?: string;
  snapshot?: number | string;
  snapshots?: unknown[];
  lufs?: number;
  peak?: number;
  level?: number;
  varies?: number;
  note?: string;
  [key: string]: unknown;
}

export interface LevelChoice {
  metric?: string;
  target?: string;
  custom?: number | string | null;
  offsets?: Record<string, { dB?: number }>;
  skipped?: number[];
}

/** Implements the `workbenchRound1` helper in the levels module. */
export const workbenchRound1 = (v: number): number => Math.round(v * 10) / 10 + 0;

/** Returns the workbench level key. */
export const workbenchLevelKey = (row: LevelRow): string =>
  [row.setlist ?? "", row.preset, row.name || "", row.snapshot].join(":");

/** Implements the `workbenchLevelOffset` helper in the levels module. */
export function workbenchLevelOffset(choice: LevelChoice, row: LevelRow): number {
  const kept = (choice.offsets || {})[workbenchLevelKey(row)];
  return Number(kept && kept.dB) || 0;
}

/** Implements the `workbenchLevelTarget` helper in the levels module. */
export function workbenchLevelTarget(rows: LevelRow[], choice: LevelChoice): { value: number | null; why: string } {
  const metric = choice.metric === "peak" ? "peak" : "lufs";
  /** Implements the `count` operation. */
  const count = (row: LevelRow): number => (row.snapshots || [row.snapshot]).length;
  if (choice.target === "custom") return customTarget(choice);
  if (typeof choice.target === "string" && choice.target.startsWith("preset:")) {
    const presetTarget = presetTargetValue(rows, choice, metric, count);
    if (presetTarget) return presetTarget;
  }
  return medianTarget(rows, choice, metric);
}

/** Implements the `customTarget` helper in the levels module. */
function customTarget(choice: LevelChoice): { value: number | null; why: string } {
  const typed = Number(choice.custom);
  return choice.custom !== null && choice.custom !== "" && Number.isFinite(typed)
    ? { value: typed, why: "your own level" }
    : { value: null, why: "type a level" };
}

/** Returns the preset target value. */
function presetTargetValue(
  rows: LevelRow[],
  choice: LevelChoice,
  metric: "lufs" | "peak",
  count: (row: LevelRow) => number,
): { value: number; why: string } | null {
  const number = Number(String(choice.target).slice(7));
  const mine = rows.filter((row) => row.preset === number && Number.isFinite(row[metric]));
  if (!mine.length) return null;
  const main = mine.reduce((a, b) => (count(b) > count(a) ? b : a));
  return {
    value: workbenchRound1((main[metric] as number) - workbenchLevelOffset(choice, main)),
    why: `as loud as ${String(number).padStart(3, "0")} ${main.name || ""}`,
  };
}

/** Implements the `medianTarget` helper in the levels module. */
function medianTarget(
  rows: LevelRow[],
  choice: LevelChoice,
  metric: "lufs" | "peak",
): { value: number | null; why: string } {
  const values = rows
    .map((row) => (row[metric] as number) - workbenchLevelOffset(choice, row))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  if (!values.length) return { value: null, why: "the middle of what you scanned" };
  const m = values.length >> 1;
  const median = values.length % 2 ? (values[m] as number) : ((values[m - 1] as number) + (values[m] as number)) / 2;
  return { value: Math.round(median * 2) / 2 + 0, why: "the middle of what you scanned" };
}

export interface LevelPlanRow extends LevelRow {
  key: string;
  now: number | undefined;
  offset: number;
  after: number | null;
  change: number | null;
  held: string;
  output: number | null;
  use: boolean;
}

/** Implements the `workbenchLevelPlan` helper in the levels module. */
export function workbenchLevelPlan(rows: LevelRow[], choice: LevelChoice): LevelPlanRow[] {
  const metric = choice.metric === "peak" ? "peak" : "lufs";
  const target = workbenchLevelTarget(rows, choice).value;
  const skipped = new Set(choice.skipped || []);
  return rows.map((row) => planRow(row, choice, metric, target, skipped));
}

/** Implements the `planRow` helper in the levels module. */
function planRow(
  row: LevelRow,
  choice: LevelChoice,
  metric: "lufs" | "peak",
  target: number | null,
  skipped: Set<number>,
): LevelPlanRow {
  const now = row[metric];
  const offset = workbenchLevelOffset(choice, row);
  const after = target == null ? null : workbenchRound1(target + offset);
  let change = after == null || !Number.isFinite(now) ? null : workbenchRound1(after - (now as number));
  if (change != null && Math.abs(change) <= (row.varies ? 1.0 : 0.5)) change = 0;
  const held = heldReason(row, change);
  const output =
    Number.isFinite(row.level) && Number.isFinite(change)
      ? workbenchRound1((row.level as number) + (change as number))
      : null;
  return {
    ...row,
    key: workbenchLevelKey(row),
    now,
    offset,
    after,
    change,
    held,
    output,
    use: !held && change !== 0 && !skipped.has(row.preset),
  };
}

/** Implements the `heldReason` helper in the levels module. */
function heldReason(row: LevelRow, change: number | null): string {
  if (row.note) return row.note;
  if (!Number.isFinite(change)) return "not measured";
  if (Math.abs(change as number) > WORKBENCH_LEVEL_TRIM)
    return `more than ${WORKBENCH_LEVEL_TRIM} dB away: check the sound itself`;
  if (Number.isFinite(row.peak) && (row.peak as number) + (change as number) > WORKBENCH_LEVEL_CEILING) {
    const p = (row.peak as number) + (change as number);
    return `would peak at ${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p).toFixed(1)} dBFS`;
  }
  return "";
}

/** Implements the `workbenchLevelChanges` helper in the levels module. */
export function workbenchLevelChanges(plan: readonly LevelPlanRow[]): Record<number, Record<string, number | null>> {
  const changes: Record<number, Record<string, number | null>> = {};
  for (const row of plan) {
    if (!row.use) continue;
    const group = changes[row.preset] ?? (changes[row.preset] = {});
    group[String(row.snapshot)] = row.change;
  }
  return changes;
}
