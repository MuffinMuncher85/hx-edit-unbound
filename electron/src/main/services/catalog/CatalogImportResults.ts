// The Import Operation result shape and its small terminal-result helpers.

import type { FeatureReadiness } from "../../../domain/backend/catalog/catalogReadiness";

export type ImportMode = "initial" | "repair" | "migration";
export type ImportState = "validating" | "staging" | "verifying" | "activated" | "rejected" | "cancelled" | "failed";

export interface CatalogImportResult {
  operationId: string;
  sourceDirectory: string;
  mode: ImportMode;
  state: ImportState;
  catalogProfile?: string;
  importedMembers: string[];
  missingOptional: string[];
  missingCore: string[];
  message: string;
  generationId?: string;
  readiness?: FeatureReadiness[];
  pendingRestart?: boolean;
}

export class ImportCancelled extends Error {}

/** An operation result in its initial validating state. */
export function baseResult(operationId: string, sourceDirectory: string, mode: ImportMode): CatalogImportResult {
  return {
    operationId,
    sourceDirectory,
    mode,
    state: "validating",
    importedMembers: [],
    missingOptional: [],
    missingCore: [],
    message: "",
  };
}

/** One-line report of the readiness carried by an activated generation. */
export function activatedMessage(readiness: FeatureReadiness[], pendingRestart: boolean): string {
  const gaps = readiness.filter((item) => item.capability !== "core" && item.state !== "available");
  const names = gaps.map((item) => `${item.missing.join(", ")}`).join("; ");
  const base =
    gaps.length === 0
      ? "Imported HX Edit 3.82 reference data. Core, Live, .hlx and Floor Art are available."
      : `Imported with gaps: Core is available, but optional data is missing (${names}).`;
  return pendingRestart ? `${base} Restart the app to use the new catalog.` : base;
}

/** Terminal result for a source that lacks one or more Core members. */
export function rejectMissingCore(result: CatalogImportResult, missingCore: string[]): CatalogImportResult {
  return {
    ...result,
    state: "rejected",
    missingCore,
    message: `Not imported: the selected folder is missing required Core members: ${missingCore.join(", ")}. Choose an HX Edit 3.82 resource folder that contains them.`,
  };
}

/** Terminal rejected result that keeps the previous state unchanged. */
export function rejected(
  result: CatalogImportResult,
  message: string,
  missingCore: string[] = [],
): CatalogImportResult {
  return { ...result, state: "rejected", missingCore, message };
}

/** Terminal cancelled result that keeps the previous state unchanged. */
export function cancelled(result: CatalogImportResult): CatalogImportResult {
  return {
    ...result,
    state: "cancelled",
    message: "Import cancelled. The previous catalog and player data are unchanged.",
  };
}
