// Renderer state for a reviewed settings backup or post-install recovery question. The Main file/dialog services
// provide the backup and plan; this view model only tracks the player's ticks and the result of confirmed writes.

import type {
  RestorePlan,
  SettingsBackup,
  SettingsChangeResult,
  SettingsFileDialogRequest,
  SettingsFileDialogResult,
  SettingsReading,
} from "../../../shared/types/floorSettings";
import { planSettingsRestore } from "../../../domain/backend/firmware/settingsRecovery";

export interface FloorSettingsRecoverySnapshot {
  mode: "backup" | "reset" | "done" | null;
  backup: SettingsBackup | null;
  plan: RestorePlan | null;
  selected: readonly string[];
  results: readonly { identifier: string; status: SettingsChangeResult }[];
}

/** Holds the selected recovery rows until the player confirms or dismisses the review. */
export class FloorSettingsRecoveryView {
  private snapshot: FloorSettingsRecoverySnapshot = emptySnapshot();
  private readonly listeners = new Set<() => void>();

  /** Subscribes the recovery dialog to changes. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Returns the stable current snapshot. */
  readonly getSnapshot = (): FloorSettingsRecoverySnapshot => this.snapshot;

  /** Shows a user-selected backup checked against the fresh reading, ticking every eligible row. */
  showBackup(backup: SettingsBackup, reading: SettingsReading): void {
    this.show("backup", backup, planSettingsRestore(backup, reading));
  }

  /** Shows the post-install question without writing anything; all offered rows start unticked. */
  showReset(plan: RestorePlan): void {
    this.show("reset", null, plan);
  }

  /** Toggles one eligible row, ignoring identifiers absent from the plan. */
  toggle(identifier: string): void {
    if (!this.snapshot.plan?.toWrite.some((row) => row.identifier === identifier)) return;
    const selected = this.snapshot.selected.includes(identifier)
      ? this.snapshot.selected.filter((item) => item !== identifier)
      : [...this.snapshot.selected, identifier];
    this.set({ ...this.snapshot, selected });
  }

  /** Returns only the reviewed, ticked writes, preserving the Floor's row order. */
  chosenPlan(): RestorePlan | null {
    const plan = this.snapshot.plan;
    if (!plan) return null;
    return { ...plan, toWrite: plan.toWrite.filter((row) => this.snapshot.selected.includes(row.identifier)) };
  }

  /** Records the per-row outcomes of the confirmed restore so the dialog can explain what happened. */
  complete(results: readonly { identifier: string; status: SettingsChangeResult }[]): void {
    this.set({ ...this.snapshot, mode: "done", results });
  }

  /** Dismisses the dialog without sending anything. */
  close(): void {
    this.set(emptySnapshot());
  }

  /** Replaces the snapshot and notifies the dialog. */
  private set(snapshot: FloorSettingsRecoverySnapshot): void {
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener();
  }

  /** Builds a fresh review; reset questions start unticked, user backups tick eligible rows. */
  private show(mode: "backup" | "reset", backup: SettingsBackup | null, plan: RestorePlan): void {
    this.set({
      mode,
      backup,
      plan,
      selected: mode === "backup" ? plan.toWrite.map((row) => row.identifier) : [],
      results: [],
    });
  }
}

function emptySnapshot(): FloorSettingsRecoverySnapshot {
  return { mode: null, backup: null, plan: null, selected: [], results: [] };
}

export const floorSettingsRecoveryView = new FloorSettingsRecoveryView();

/** Calls Main's file-dialog boundary; a missing desktop API is reported, never guessed around. */
export async function requestSettingsFile(request: SettingsFileDialogRequest): Promise<SettingsFileDialogResult> {
  const api = typeof window === "undefined" ? undefined : window.hxApi || window.hxWebview;
  if (!api || typeof api.settingsFiles !== "function")
    return { ok: false, reason: "The desktop settings file dialog is unavailable." };
  return api.settingsFiles(request);
}
