// Small helpers shared by the live optimizer, lighter-version and training-tool job services.

import { unlinkSync } from "node:fs";

export const STANDARD_STEPS = 3000;
export const LIGHT_STEPS: Readonly<Record<string, number>> = { quick: 800, standard: 3000, deep: 10000 };
export const LIGHT_LAYERS = new Set(["23", "20", "16", "14"]);
export const OPTIMIZE_KEYS = new Set(["pedal", "light16", "light14"]);

const PROGRESS_SKIP = new Set(["jobId", "stage", "percent", "message"]);

export type OptimizeKey = "pedal" | "light16" | "light14";
export type PendingJob =
  | { kind: "optimize"; identity: string; key: string }
  | { kind: "light"; identity: string; spec: string }
  | { kind: "listen"; identity: string; key: string };

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function cancelledError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  return "code" in error && (error as { code?: unknown }).code === "cancelled";
}

export function unlinkQuiet(path: string): void {
  try {
    unlinkSync(path);
  } catch {
    // The partial file is absent when the job failed before writing anything.
  }
}

export function jobFields(progress: Record<string, unknown>): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(progress)) {
    if (!PROGRESS_SKIP.has(key)) fields[key] = value;
  }
  return fields;
}

export function identityText(value: unknown): string {
  return typeof value === "string" ? value : "";
}
