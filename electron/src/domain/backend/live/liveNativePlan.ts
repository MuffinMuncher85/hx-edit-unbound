// Validation of the .hlx edit plan before the live session applies it to the unit.

import { isRecord } from "../catalog/catalogRecord";
import { GRID_SIZE, SECTION_DSP } from "../helix/helixBlob";
import type { HlxPlanStep } from "../helix/hlxConvert";

const SLOT_COUNT = SECTION_DSP.length * GRID_SIZE;
const MAX_WARNINGS = 4;
const MAX_SKIPPED_TEXT = 500;

export interface CheckedPlan {
  steps: HlxPlanStep[];
  warnings: string[];
}

/** Checks the plan. */
export function checkPlan(plan: unknown, symbols: readonly { symbol: string }[]): CheckedPlan | { error: string } {
  const shape = planShape(plan);
  if (!shape) {
    return { error: "The .hlx file could not be imported: its edit plan is incomplete." };
  }
  if (shape.skipped.length > 0) return { error: skippedError(shape.skipped) };
  if (!shape.steps.every((step) => validStep(step, symbols))) {
    return { error: "The .hlx file could not be imported: its edit plan has an invalid step." };
  }
  return {
    steps: (shape.steps as HlxPlanStep[]).map((step) => ({
      ...step,
      paired: step.paired ?? null,
    })),
    warnings: warningList(shape.warnings),
  };
}

/** Implements the `planShape` helper in the live native plan module. */
function planShape(plan: unknown): {
  steps: unknown[];
  skipped: unknown[];
  warnings: unknown;
} | null {
  if (!isRecord(plan)) return null;
  const { steps, skipped, warnings } = plan;
  if (!Array.isArray(steps) || !Array.isArray(skipped)) return null;
  return { steps, skipped, warnings };
}

/** Implements the `skippedError` helper in the live native plan module. */
function skippedError(skipped: readonly unknown[]): string {
  const text = skipped
    .map((item) => String(item))
    .join("; ")
    .slice(0, MAX_SKIPPED_TEXT);
  return `The .hlx file would lose content the converter could not place: ${text}`;
}

/** Implements the `warningList` helper in the live native plan module. */
function warningList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item)
    .map((item) => String(item))
    .slice(0, MAX_WARNINGS);
}

/** Implements the `validStep` helper in the live native plan module. */
function validStep(step: unknown, symbols: readonly { symbol: string }[]): boolean {
  if (!isRecord(step)) return false;
  const block = step["block"];
  const model = step["model"];
  return (
    Number.isInteger(block) &&
    (block as number) >= 0 &&
    (block as number) < SLOT_COUNT &&
    Number.isInteger(model) &&
    symbolAt(symbols, model as number) !== "" &&
    typeof step["enabled"] === "boolean" &&
    Array.isArray(step["params"])
  );
}

/** Implements the `symbolAt` helper in the live native plan module. */
function symbolAt(symbols: readonly { symbol: string }[], model: number): string {
  if (model < 0 || model >= symbols.length) return "";
  return symbols[model]?.symbol ?? "";
}
