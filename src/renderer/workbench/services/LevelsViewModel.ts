// Pure Levels view-model building: rows, target axis, action labels and progress for LevelsView.

import { workbenchLevelPlan, workbenchLevelTarget } from "../../../domain/workbench";
import type { LevelChoice, LevelPlanRow as DomainPlanRow } from "../../../domain/workbench/levels/levels";
import type { LevelingState, LevelPlanRow, LevelPrefs, LevelRow } from "./LevelsTypes";

export const LEVELS_WHAT = "Evens out the volume of your presets and snapshots, so they are all as loud as each other.";

export interface LevelsModelInput {
  full: boolean;
  leveling: LevelingState | null;
  levelText: string;
  levelBusy: boolean;
  prefs: LevelPrefs;
  scope: string;
  from: number | null;
  to: number | null;
  presets: number[];
  skipped: Set<number>;
  ready: boolean;
  signal: string;
  unit: string;
  running: string | null;
  estimate: (count: number) => string;
  stateSetlist: number | null | undefined;
  number3: (value: number) => string;
  setlistName: (index: number) => string;
}

interface AxisScale {
  target: number | null | undefined;
  x: (value: number) => number;
}

export function buildLevelsModel(input: LevelsModelInput): Record<string, unknown> {
  if (!input.leveling) return { waiting: input.levelText || "Opening Levels…", full: input.full };
  const leveling = input.leveling;
  const rows = leveling.rows || [];
  const running = input.running;
  const choice: LevelChoice = { ...input.prefs, skipped: [...input.skipped] };
  const plan = workbenchLevelPlan(rows, choice) as unknown as LevelPlanRow[];
  const target = workbenchLevelTarget(rows, choice);
  const current = leveling.current && leveling.current.preset;
  let from = input.from;
  let to = input.to;
  const presetsScanned = [...new Set(rows.map((row) => row.preset))];
  const options = [
    ["middle", "The middle of the scan"],
    ...presetsScanned.map((n) => [
      "preset:" + n,
      "As loud as " + input.number3(n) + " " + ((rows.find((row) => row.preset === n) || {}).name || ""),
    ]),
    ["custom", "My own level"],
  ];
  const center = target.value != null ? target.value : average(rows, input.prefs.metric);
  const lo = Math.floor(center - 10);
  const hi = lo + 16;
  const scale: AxisScale = { target: target.value, x: (v) => Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100)) };
  const ticks: Array<{ text: string; left: number; target?: boolean }> = [lo, lo + 4, lo + 8, lo + 12, hi].map((v) => ({
    text: String(v),
    left: scale.x(v),
  }));
  if (target.value != null)
    ticks.push({
      text: "Target " + target.value.toFixed(1) + " " + input.unit,
      left: scale.x(target.value),
      target: true,
    });
  const groups = buildGroups(input, leveling, plan, rows, current, scale, running);
  const guitars = leveling.guitars || [];
  const signal = input.signal;
  const guitar = guitars.find((g) => g.id === signal);
  const chosen = plan.filter((row) => row.use);
  const chosenPresets = new Set(chosen.map((row) => row.preset));
  const lastUndo = leveling.undo;
  const count = Math.max(1, input.presets.length);
  return {
    ...descriptors(
      input,
      leveling,
      rows,
      running,
      guitar,
      signal,
      guitars,
      lastUndo,
      chosen,
      chosenPresets,
      count,
      plan,
    ),
    targetOptions: options.map(([value, label]) => ({ value, label })),
    targetValue: options.some(([value]) => value === input.prefs.target) ? input.prefs.target : "middle",
    custom: input.prefs.custom == null ? "" : String(input.prefs.custom),
    customVisible: input.prefs.target === "custom",
    metric: input.prefs.metric,
    snapshots: input.prefs.snapshots,
    scope: input.scope,
    rangeFrom: from ?? "",
    rangeTo: to ?? "",
    rangeHidden: input.scope !== "range",
    setlistLabel:
      input.stateSetlist !== null && Number.isInteger(input.stateSetlist)
        ? "in " + input.setlistName(input.stateSetlist as number)
        : "",
    axis: {
      title: target.value != null ? target.why : "",
      ticks,
      targetLeft: target.value != null ? scale.x(target.value) : null,
    },
    groups,
    empty: !rows.length,
    levelsWhat: LEVELS_WHAT,
  };
}

function average(rows: LevelRow[], metric: string): number {
  const values = rows.map((row) => row[metric as keyof LevelRow] as number).filter(Number.isFinite);
  return values.length ? values.reduce((a, b) => a + b) / values.length : -14;
}

function buildGroups(
  input: LevelsModelInput,
  leveling: LevelingState,
  plan: LevelPlanRow[],
  rows: LevelRow[],
  current: { preset?: number } | undefined,
  scale: AxisScale,
  running: string | null,
): Record<string, unknown>[] {
  const presetsScanned = [...new Set(rows.map((row) => row.preset))];
  return [...new Set(plan.map((row) => row.preset))].map((number) => {
    const mine = plan.filter((row) => row.preset === number);
    const last = (leveling.leveled || {})[[mine[0]?.setlist ?? "", number, mine[0]?.name || ""].join(":")];
    const left = (leveling.skipped || {})[number] || [];
    return {
      number,
      numText: input.number3(number),
      name: mine[0]?.name || "",
      current: current && current.preset === number,
      skipped: input.skipped.has(number),
      snapshotCount: mine.reduce((n, row) => n + (row.snapshots || [row.snapshot]).length, 0),
      lastLeveledText: last
        ? "last leveled " +
          new Date(last.when).toLocaleDateString(undefined, { month: "short", day: "numeric" }) +
          (last.with ? " with " + last.with : "")
        : "",
      canSkip: presetsScanned.length > 1,
      skipLabel: input.skipped.has(number) ? "Include" : "Skip",
      notScanned: left.length
        ? "Not scanned: snapshot" +
          (left.length === 1 ? " " : "s ") +
          left.join(", ") +
          ". Choose All in use to include " +
          (left.length === 1 ? "it" : "them") +
          "."
        : "",
      rows: mine.map((row) => levelRowModel(row, scale, running, input.skipped, input.unit)),
    };
  });
}

function descriptors(
  input: LevelsModelInput,
  leveling: LevelingState,
  rows: LevelRow[],
  running: string | null,
  guitar: { id: string; name: string } | undefined,
  signal: string,
  guitars: { id: string; name: string }[],
  lastUndo: { presets: number[]; saved?: boolean } | undefined,
  chosen: LevelPlanRow[],
  chosenPresets: Set<number>,
  count: number,
  _plan: LevelPlanRow[],
): Record<string, unknown> {
  return {
    full: input.full,
    waiting: null,
    message: input.levelText,
    ready: input.ready,
    running,
    guitars: guitars.map((g) => ({ id: g.id, name: g.name })),
    namAvailable: !!leveling.nam,
    signal,
    recordLabel: guitar ? "Record again…" : "Record my guitar…",
    recordPrimary: !guitars.length,
    recordDisabled: !!running || input.levelBusy,
    recordHidden: signal === "nam",
    removeVisible: !!guitar,
    removeDisabled: !!running || input.levelBusy,
    scanLabel: rows.length ? "Scan again" : "Scan",
    scanDisabled: !!running || input.levelBusy || !input.ready,
    scanTitle: input.ready
      ? "Measure the chosen presets and snapshots. Nothing changes until you Apply."
      : "First, record your guitar: 10 seconds of normal playing.",
    cancelVisible: running === "scan" || running === "guitar",
    progress: running
      ? {
          text: leveling.progress || "",
          fraction: Number.isFinite(leveling.fraction)
            ? Math.round(100 * Math.max(0, Math.min(1, leveling.fraction as number)))
            : null,
        }
      : {
          text: !input.ready
            ? "First, record your guitar: 10 seconds of normal playing."
            : input.estimate(count) +
              (input.presets.length > 1 ? " for " + input.presets.length + " presets" : " for this preset") +
              ".",
          hint: true,
        },
    applyLabel: !chosen.length
      ? "Apply"
      : "Apply " +
        chosen.length +
        " change" +
        (chosen.length === 1 ? "" : "s") +
        (chosenPresets.size > 1 ? " to " + chosenPresets.size + " presets" : ""),
    applyDisabled: !!running || input.levelBusy || !chosen.length,
    applyTitle:
      "Set each output Level as shown. The current preset is changed but not saved; other presets are changed and saved (the old levels are kept for Undo).",
    undoLabel: lastUndo
      ? "Undo last Apply (" + lastUndo.presets.map(input.number3).join(", ") + (lastUndo.saved ? ", saved" : "") + ")"
      : "Undo last Apply",
    undoDisabled: !lastUndo || !!running || input.levelBusy,
    emptyTitle: running ? "Scanning…" : "Nothing measured yet",
    emptyText:
      "Choose the presets and snapshots on the left, then Scan. The amp stays silent: the Floor plays to USB only while it measures. Nothing changes until you Apply.",
  };
}

function levelRowModel(
  row: LevelPlanRow,
  scale: AxisScale,
  running: string | null,
  skipped: Set<number>,
  unit: string,
): Record<string, unknown> {
  const kind = row.held ? "held" : row.change ? (row.change > 0 ? "up" : "dn") : "same";
  const numbers = row.snapshots || [row.snapshot];
  let labelMain: string;
  let labelSmall = "";
  let labelTitle = "";
  if (numbers.length === 1) labelMain = row.snapName || "Snapshot " + String(row.snapshot);
  else {
    const run = numbers.every((n, i) => i === 0 || n === (numbers[i - 1] as number) + 1);
    labelMain =
      "Snapshots " + (run ? String(numbers[0]) + "–" + String(numbers[numbers.length - 1]) : numbers.join(", "));
    labelSmall = " · sound alike";
  }
  if (row.varies) {
    labelSmall += " · varies ±" + row.varies.toFixed(1);
    labelTitle = "Its loudness moves on its own: measured several times, the middle reading counts.";
  }
  let changeText: string;
  let changeTitle = "";
  let changeSmall = "";
  if (row.held) {
    changeText = row.held;
    changeTitle = row.held;
  } else if (!row.change) changeText = "on target";
  else {
    changeText = signed1(row.change) + " dB";
    if (Number.isFinite(row.level)) changeSmall = " → " + signed1(row.output);
    changeTitle =
      "The output block's Level in HX Edit: " +
      (Number.isFinite(row.level)
        ? signed1(row.level) + " → " + signed1(row.output) + " dB"
        : signed1(row.change) + " dB");
  }
  return {
    key: row.key,
    kind,
    off: skipped.has(row.preset),
    labelMain,
    labelSmall,
    labelTitle,
    bar:
      row.change && Number.isFinite(row.now) && row.after != null
        ? {
            left: scale.x(Math.min(row.now as number, row.after)),
            width: scale.x(Math.max(row.now as number, row.after)) - scale.x(Math.min(row.now as number, row.after)),
          }
        : null,
    nowLeft: Number.isFinite(row.now) ? scale.x(row.now as number) : null,
    afterLeft: row.change && row.after != null ? scale.x(row.after) : null,
    trackTitle:
      Number.isFinite(row.now) && row.after != null
        ? "Now " + (row.now as number).toFixed(1) + " " + unit + ", target " + row.after.toFixed(1)
        : "",
    measured: Number.isFinite(row.now) ? (row.now as number).toFixed(1) : "—",
    changeText,
    changeSmall,
    changeTitle,
    offset: row.offset,
    offsetText: row.offset ? signed1(row.offset).replace(".0", "") : "",
    offsetDisabled: !!running || !Number.isFinite(row.now),
  };
}

export function signed1(v: number | null | undefined): string {
  return v == null ? "—" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1);
}

export type { DomainPlanRow };
