// The Levels preset groups, each with its plan rows and skip/last-leveled state.

import type { LevelPlanRow, LevelingState, LevelRow } from "./LevelsTypes";
import type { AxisScale, LevelsModelInput } from "./LevelsViewModelTypes";
import { levelRowModel } from "./LevelsViewRows";

interface LastLeveled {
  when: string;
  with?: string;
}

/** Returns the last leveled text. */
function lastLeveledText(last: LastLeveled | undefined): string {
  if (!last) return "";
  return (
    "last leveled " +
    new Date(last.when).toLocaleDateString(undefined, { month: "short", day: "numeric" }) +
    (last.with ? " with " + last.with : "")
  );
}

/** Returns the not scanned text. */
function notScannedText(left: number[]): string {
  if (!left.length) return "";
  const one = left.length === 1;
  return (
    "Not scanned: snapshot" +
    (one ? " " : "s ") +
    left.join(", ") +
    ". Choose All in use to include " +
    (one ? "it" : "them") +
    "."
  );
}

/** Returns the group model. */
function groupModel(
  input: LevelsModelInput,
  leveling: LevelingState,
  plan: LevelPlanRow[],
  number: number,
  scale: AxisScale,
  running: string | null,
  current: { preset?: number } | undefined,
  presetsScanned: number[],
): Record<string, unknown> {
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
    lastLeveledText: lastLeveledText(last),
    canSkip: presetsScanned.length > 1,
    skipLabel: input.skipped.has(number) ? "Include" : "Skip",
    notScanned: notScannedText(left),
    rows: mine.map((row) => levelRowModel(row, scale, running, input.skipped, input.unit)),
  };
}

/** Builds the groups. */
export function buildGroups(
  input: LevelsModelInput,
  leveling: LevelingState,
  plan: LevelPlanRow[],
  rows: LevelRow[],
  current: { preset?: number } | undefined,
  scale: AxisScale,
  running: string | null,
): Record<string, unknown>[] {
  const presetsScanned = [...new Set(rows.map((row) => row.preset))];
  return [...new Set(plan.map((row) => row.preset))].map((number) =>
    groupModel(input, leveling, plan, number, scale, running, current, presetsScanned),
  );
}
