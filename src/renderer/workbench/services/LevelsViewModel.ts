// Pure Levels view-model building: rows, target axis, action labels and progress for LevelsView.

import { workbenchLevelPlan, workbenchLevelTarget } from "../../../domain/workbench";
import type { LevelChoice, LevelPlanRow as DomainPlanRow } from "../../../domain/workbench/levels/levels";
import type { LevelPlanRow, LevelRow } from "./LevelsTypes";
import type { LevelAxis } from "./LevelsViewAxis";
import { buildLevelAxis } from "./LevelsViewAxis";
import { buildDescriptors } from "./LevelsViewDescriptors";
import { buildGroups } from "./LevelsViewGroups";
import type { LevelsModelInput } from "./LevelsViewModelTypes";

export const LEVELS_WHAT = "Evens out the volume of your presets and snapshots, so they are all as loud as each other.";

export type { LevelsModelInput } from "./LevelsViewModelTypes";
export { signed1 } from "./LevelsViewRows";
export type { DomainPlanRow };

/** Implements the `setlistLabel` helper in the levels view model module. */
function setlistLabel(input: LevelsModelInput): string {
  return input.stateSetlist !== null && Number.isInteger(input.stateSetlist)
    ? "in " + input.setlistName(input.stateSetlist as number)
    : "";
}

/** Implements the `viewFields` helper in the levels view model module. */
function viewFields(
  input: LevelsModelInput,
  target: { value: number | null; why: string },
  axis: LevelAxis,
  rows: LevelRow[],
): Record<string, unknown> {
  return {
    targetOptions: axis.options.map(([value, label]) => ({ value, label })),
    targetValue: axis.options.some(([value]) => value === input.prefs.target) ? input.prefs.target : "middle",
    custom: input.prefs.custom == null ? "" : String(input.prefs.custom),
    customVisible: input.prefs.target === "custom",
    metric: input.prefs.metric,
    snapshots: input.prefs.snapshots,
    scope: input.scope,
    rangeFrom: input.from ?? "",
    rangeTo: input.to ?? "",
    rangeHidden: input.scope !== "range",
    setlistLabel: setlistLabel(input),
    axis: {
      title: target.value != null ? target.why : "",
      ticks: axis.ticks,
      targetLeft: target.value != null ? axis.scale.x(target.value) : null,
    },
    empty: !rows.length,
    levelsWhat: LEVELS_WHAT,
  };
}

/** Builds the levels model. */
export function buildLevelsModel(input: LevelsModelInput): Record<string, unknown> {
  if (!input.leveling) return { waiting: input.levelText || "Opening Levels…", full: input.full };
  const leveling = input.leveling;
  const rows = leveling.rows || [];
  const choice: LevelChoice = { ...input.prefs, skipped: [...input.skipped] };
  const plan = workbenchLevelPlan(rows, choice) as unknown as LevelPlanRow[];
  const target = workbenchLevelTarget(rows, choice);
  const axis = buildLevelAxis(input, rows, target);
  return {
    ...buildDescriptors(input, leveling, plan),
    ...viewFields(input, target, axis, rows),
    groups: buildGroups(
      input,
      leveling,
      plan,
      rows,
      leveling.current && leveling.current.preset,
      axis.scale,
      input.running,
    ),
  };
}
