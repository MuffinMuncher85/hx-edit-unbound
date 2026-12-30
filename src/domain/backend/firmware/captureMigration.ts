// Plan moving Lite captures from User IR slots to the Floor store without changing their numbers.
// The planner never writes: every blocked or uncertain row is presented to the player before any migration step.

import type { CaptureMigrationView, MigrationRow } from "../../../shared/types/floorCaptureIdentity";
import type { StoreEntry } from "../../../shared/types/floorCapture";
import type { CaptureKind, FirmwareCapabilityState } from "../../../shared/types/floorFirmware";

export interface MigrationCandidate {
  captureId: string;
  version: CaptureKind;
  fromIrSlot: number;
  identity: string;
}

export interface MigrationPlanInput {
  jobId: string;
  state: FirmwareCapabilityState;
  entries: readonly StoreEntry[] | null;
  candidates: readonly MigrationCandidate[];
}

type MigrationBase = Pick<MigrationRow, "captureId" | "version" | "fromIrSlot"> & { toStoreNumber?: number };

/** Builds a review-only plan with one row per candidate and no implicit conflict resolution. */
export function planCaptureMigration(input: MigrationPlanInput): CaptureMigrationView {
  const rows = input.candidates.map((candidate) => migrationRow(input, candidate));
  return {
    id: input.jobId,
    connectionId: input.state.status === "current" ? input.state.capabilities.connectionId : "unknown",
    rows,
    running: false,
    canResume: rows.some((row) => row.state === "pending"),
  };
}

/** Classifies a single candidate; a null entry list means the Floor has not given a complete read. */
function migrationRow(input: MigrationPlanInput, candidate: MigrationCandidate): MigrationRow {
  const base = {
    captureId: candidate.captureId,
    version: candidate.version,
    identity: candidate.identity,
    fromIrSlot: candidate.fromIrSlot,
  };
  const blocked = blockedMigration(base, input, candidate);
  if (blocked) return blocked;
  return plannedMigration(base, input.entries as readonly StoreEntry[], candidate);
}

/** Returns a non-writable row for prerequisites that cannot or must not be planned yet. */
function blockedMigration(
  base: MigrationBase,
  input: MigrationPlanInput,
  candidate: MigrationCandidate,
): MigrationRow | null {
  if (candidate.version === "full") return blocked(base, "not-movable", "Full captures are never moved automatically.");
  if (input.state.status !== "current")
    return blocked(base, "not-movable", "The Floor must be identified again before migration.");
  if (input.state.capabilities.captureStore.mode !== "all-kinds")
    return blocked(base, "not-movable", "This firmware does not keep Lite captures in its store.");
  if (!input.entries)
    return blocked(base, "requires-read-back", "Read the Floor's slots and store again before planning.");
  return null;
}

/** Builds a blocked row from its review classification and player-facing reason. */
function blocked(base: MigrationBase, preflight: MigrationRow["preflight"], detail: string): MigrationRow {
  return { ...base, preflight, state: "blocked", detail };
}

/** Resolves an existing entry, duplicate or free number for a row whose prerequisites are present. */
function plannedMigration(
  base: MigrationBase,
  entries: readonly StoreEntry[],
  candidate: MigrationCandidate,
): MigrationRow {
  const existing = entries.find((entry) => entry.number === candidate.fromIrSlot);
  if (existing?.identity === candidate.identity && existing.kind === candidate.version) {
    return {
      ...base,
      toStoreNumber: candidate.fromIrSlot,
      preflight: "already-in-store",
      state: "verified",
      detail: "Already at this number in the store.",
    };
  }
  if (existing)
    return blocked(
      { ...base, toStoreNumber: candidate.fromIrSlot },
      "conflict",
      `Number ${candidate.fromIrSlot} holds another capture (${existing.name}).`,
    );
  const duplicate = entries.find(
    (entry) => entry.identity === candidate.identity && entry.number !== candidate.fromIrSlot,
  );
  if (duplicate) return blocked(base, "conflict", `The same capture is already stored at Model ${duplicate.number}.`);
  return {
    ...base,
    toStoreNumber: candidate.fromIrSlot,
    preflight: "planned",
    state: "pending",
    detail: `Move to Model ${candidate.fromIrSlot}.`,
  };
}

/** Checks a completed row against a fresh read; a matching number plus identity is the only verified result. */
export function migrationVerified(
  row: MigrationRow,
  entries: readonly StoreEntry[],
  expectedIdentity: string,
): boolean {
  return entries.some(
    (entry) => entry.number === row.toStoreNumber && entry.identity === expectedIdentity && entry.kind === row.version,
  );
}
