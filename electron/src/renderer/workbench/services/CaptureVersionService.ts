// Renderer view for a version-change plan and its read-back result. It turns blockers, corrective advice, Discard
// warnings and put-back availability into plain words for the library and snapshot UI.

import type {
  VersionBlocker,
  VersionChangePlan,
  VersionChangeResult,
} from "../../../shared/types/floorCaptureIdentity";
import type { ServerMessage } from "../../../shared/protocol/messages";

export interface CaptureVersionSnapshot {
  plan: VersionChangePlan | null;
  result: VersionChangeResult | null;
}

/** One human sentence per blocker, naming the snapshot/controller and missing capture version. */
export function versionBlockerWords(blocker: VersionBlocker): string {
  if (blocker.kind === "snapshot")
    return `${blocker.snapshotName} uses amp ${blocker.ampNumber}, which has no ${blocker.version} version.`;
  if (blocker.kind === "controller")
    return `The ${blocker.controller} controller range has no ${blocker.version} version.`;
  if (blocker.kind === "discard")
    return `Snapshot Edits is Discard: ${blocker.snapshots.join(", ")} would lose their settings.`;
  if (blocker.kind === "missing-version") return `The Floor has no installed ${blocker.version} version for this amp.`;
  return "A NAM A2 Full holds only one amplifier; snapshots use different amps.";
}

/** Whether the current plan carries a Discard danger that needs a visible warning. */
export function versionDiscardWarning(plan: VersionChangePlan): string | null {
  const blocker = plan.blockers.find((item) => item.kind === "discard");
  return blocker ? versionBlockerWords(blocker) : null;
}

/** Holds the latest plan/result and exposes their human-readable warnings. */
export class CaptureVersionView {
  private snapshot: CaptureVersionSnapshot = { plan: null, result: null };
  private readonly listeners = new Set<() => void>();

  /** Subscribes the version UI to plan/result messages. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Returns the stable current snapshot. */
  readonly getSnapshot = (): CaptureVersionSnapshot => this.snapshot;

  /** Consumes Main's typed version plan/result messages. */
  receive(message: ServerMessage): boolean {
    if (message.type === "versionChangePlan") {
      this.set({ plan: message.plan, result: null });
      return true;
    }
    if (message.type === "versionChange") {
      this.set({ ...this.snapshot, result: message.result });
      return true;
    }
    return false;
  }

  /** Stores an explicit plan for a renderer preview or review flow. */
  showPlan(plan: VersionChangePlan): void {
    this.set({ plan, result: null });
  }

  /** Dismisses the currently shown plan/result. */
  close(): void {
    this.set({ plan: null, result: null });
  }

  /** Replaces the snapshot and notifies subscribers. */
  private set(snapshot: CaptureVersionSnapshot): void {
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener();
  }
}

export const captureVersionView = new CaptureVersionView();
