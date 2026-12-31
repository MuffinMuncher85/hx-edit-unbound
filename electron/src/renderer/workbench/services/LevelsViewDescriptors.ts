// The Levels header, record/scan/apply/undo controls and the progress text.

import type { LevelPlanRow, LevelingState } from "./LevelsTypes";
import type { LevelsModelInput } from "./LevelsViewModelTypes";

/** Implements the `recordFields` helper in the levels view descriptors module. */
function recordFields(
  input: LevelsModelInput,
  leveling: LevelingState,
  running: string | null,
): Record<string, unknown> {
  const guitars = leveling.guitars || [];
  const signal = input.signal;
  const guitar = guitars.find((g) => g.id === signal);
  const disabled = !!running || input.levelBusy;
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
    recordDisabled: disabled,
    recordHidden: signal === "nam",
    removeVisible: !!guitar,
    removeDisabled: disabled,
  };
}

/** Implements the `scanFields` helper in the levels view descriptors module. */
function scanFields(input: LevelsModelInput, rows: unknown[], running: string | null): Record<string, unknown> {
  const disabled = !!running || input.levelBusy;
  return {
    scanLabel: rows.length ? "Scan again" : "Scan",
    scanDisabled: disabled || !input.ready,
    scanTitle: input.ready
      ? "Measure the chosen presets and snapshots. Nothing changes until you Apply."
      : "First, record your guitar: 10 seconds of normal playing.",
    cancelVisible: running === "scan" || running === "guitar",
  };
}

/** Implements the `progressFields` helper in the levels view descriptors module. */
function progressFields(
  input: LevelsModelInput,
  leveling: LevelingState,
  running: string | null,
  count: number,
): Record<string, unknown> {
  if (running)
    return {
      progress: {
        text: leveling.progress || "",
        fraction: Number.isFinite(leveling.fraction)
          ? Math.round(100 * Math.max(0, Math.min(1, leveling.fraction as number)))
          : null,
      },
    };
  const hint = "First, record your guitar: 10 seconds of normal playing.";
  return {
    progress: {
      text: !input.ready
        ? hint
        : input.estimate(count) +
          (input.presets.length > 1 ? " for " + input.presets.length + " presets" : " for this preset") +
          ".",
      hint: true,
    },
  };
}

/** Applies the fields. */
function applyFields(
  input: LevelsModelInput,
  leveling: LevelingState,
  plan: LevelPlanRow[],
  running: string | null,
): Record<string, unknown> {
  const chosen = plan.filter((row) => row.use);
  const chosenPresets = new Set(chosen.map((row) => row.preset));
  const lastUndo = leveling.undo;
  const disabled = !!running || input.levelBusy;
  return {
    applyLabel: !chosen.length
      ? "Apply"
      : "Apply " +
        chosen.length +
        " change" +
        (chosen.length === 1 ? "" : "s") +
        (chosenPresets.size > 1 ? " to " + chosenPresets.size + " presets" : ""),
    applyDisabled: disabled || !chosen.length,
    applyTitle:
      "Set each output Level as shown. The current preset is changed but not saved; other presets are changed and saved (the old levels are kept for Undo).",
    undoLabel: lastUndo
      ? "Undo last Apply (" + lastUndo.presets.map(input.number3).join(", ") + (lastUndo.saved ? ", saved" : "") + ")"
      : "Undo last Apply",
    undoDisabled: !lastUndo || disabled,
  };
}

/** Implements the `emptyFields` helper in the levels view descriptors module. */
function emptyFields(running: string | null): Record<string, unknown> {
  return {
    emptyTitle: running ? "Scanning…" : "Nothing measured yet",
    emptyText:
      "Choose the presets and snapshots on the left, then Scan. The amp stays silent: the Floor plays to USB only while it measures. Nothing changes until you Apply.",
  };
}

/** Builds the descriptors. */
export function buildDescriptors(
  input: LevelsModelInput,
  leveling: LevelingState,
  plan: LevelPlanRow[],
): Record<string, unknown> {
  const rows = leveling.rows || [];
  const running = input.running;
  const count = Math.max(1, input.presets.length);
  return {
    ...recordFields(input, leveling, running),
    ...scanFields(input, rows, running),
    ...progressFields(input, leveling, running, count),
    ...applyFields(input, leveling, plan, running),
    ...emptyFields(running),
  };
}
