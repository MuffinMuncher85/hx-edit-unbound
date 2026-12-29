// One Levels plan row's display model: labels, the change bar and its offset.

import type { LevelPlanRow } from "./LevelsTypes";
import type { AxisScale } from "./LevelsViewModelTypes";

interface SnapshotLabels {
  labelMain: string;
  labelSmall: string;
  labelTitle: string;
}

interface ChangeLabels {
  changeText: string;
  changeTitle: string;
  changeSmall: string;
}

interface BarLabels {
  bar: { left: number; width: number } | null;
  nowLeft: number | null;
  afterLeft: number | null;
  trackTitle: string;
}

/** Implements the `snapshotLabels` helper in the levels view rows module. */
function snapshotLabels(row: LevelPlanRow): SnapshotLabels {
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
  return { labelMain, labelSmall, labelTitle };
}

/** Implements the `changeLabels` helper in the levels view rows module. */
function changeLabels(row: LevelPlanRow): ChangeLabels {
  if (row.held) return { changeText: row.held, changeTitle: row.held, changeSmall: "" };
  if (!row.change) return { changeText: "on target", changeTitle: "", changeSmall: "" };
  const changeText = signed1(row.change) + " dB";
  const changeSmall = Number.isFinite(row.level) ? " → " + signed1(row.output) : "";
  const changeTitle =
    "The output block's Level in HX Edit: " +
    (Number.isFinite(row.level)
      ? signed1(row.level) + " → " + signed1(row.output) + " dB"
      : signed1(row.change) + " dB");
  return { changeText, changeTitle, changeSmall };
}

/** Implements the `barLabels` helper in the levels view rows module. */
function barLabels(row: LevelPlanRow, scale: AxisScale, unit: string): BarLabels {
  const hasNow = Number.isFinite(row.now);
  const hasAfter = row.after != null;
  const bar =
    row.change && hasNow && hasAfter
      ? {
          left: scale.x(Math.min(row.now as number, row.after as number)),
          width:
            scale.x(Math.max(row.now as number, row.after as number)) -
            scale.x(Math.min(row.now as number, row.after as number)),
        }
      : null;
  return {
    bar,
    nowLeft: hasNow ? scale.x(row.now as number) : null,
    afterLeft: row.change && hasAfter ? scale.x(row.after as number) : null,
    trackTitle:
      hasNow && hasAfter
        ? "Now " + (row.now as number).toFixed(1) + " " + unit + ", target " + (row.after as number).toFixed(1)
        : "",
  };
}

/** Returns the level row model. */
export function levelRowModel(
  row: LevelPlanRow,
  scale: AxisScale,
  running: string | null,
  skipped: Set<number>,
  unit: string,
): Record<string, unknown> {
  const kind = row.held ? "held" : row.change ? (row.change > 0 ? "up" : "dn") : "same";
  const labels = snapshotLabels(row);
  const change = changeLabels(row);
  const bars = barLabels(row, scale, unit);
  return {
    key: row.key,
    kind,
    off: skipped.has(row.preset),
    labelMain: labels.labelMain,
    labelSmall: labels.labelSmall,
    labelTitle: labels.labelTitle,
    bar: bars.bar,
    nowLeft: bars.nowLeft,
    afterLeft: bars.afterLeft,
    trackTitle: bars.trackTitle,
    measured: Number.isFinite(row.now) ? (row.now as number).toFixed(1) : "—",
    changeText: change.changeText,
    changeSmall: change.changeSmall,
    changeTitle: change.changeTitle,
    offset: row.offset,
    offsetText: row.offset ? signed1(row.offset).replace(".0", "") : "",
    offsetDisabled: !!running || !Number.isFinite(row.now),
  };
}

/** Implements the `signed1` helper in the levels view rows module. */
export function signed1(v: number | null | undefined): string {
  return v == null ? "—" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1);
}
