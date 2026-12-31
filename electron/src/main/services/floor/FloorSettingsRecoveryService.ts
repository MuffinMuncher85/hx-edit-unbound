// Startup-side settings recovery: read the application-owned kept copy and return a decision/plan.
// This service never writes Floor settings; the player must explicitly choose the offered restore.

import type { RestorePlan, SettingsChangeResult, SettingsReading } from "../../../shared/types/floorSettings";
import {
  decideSettingsRecovery,
  type SettingsRecoveryDecision,
} from "../../../domain/backend/firmware/settingsRecovery";
import type { FloorSettingsFiles } from "./FloorSettingsFiles";

interface RecoveryWriteResult {
  identifier: string;
  status: SettingsChangeResult;
}

export interface RecoveryRunResult {
  results: readonly RecoveryWriteResult[];
  stoppedAt?: string;
}

/** Produces an automatic-reset offer from the kept copy without issuing any write. */
export class FloorSettingsRecoveryService {
  private pending: RestorePlan | null = null;

  constructor(private readonly files: FloorSettingsFiles) {}

  /** Reads the kept record and classifies the current reading; invalid/missing records offer nothing. */
  async inspect(keptPath: string, reading: SettingsReading): Promise<SettingsRecoveryDecision> {
    const kept = await this.files.readKept(keptPath);
    return decideSettingsRecovery(kept, reading);
  }

  /** Startup entry point: reads one fresh setting only after a complete read and remembers an opt-in question. */
  async startup(keptPath: string, read: () => Promise<SettingsReading>): Promise<SettingsRecoveryDecision> {
    const decision = await this.inspect(keptPath, await read());
    this.pending = decision.status === "reset" ? decision.plan : null;
    return decision;
  }

  /** Returns the unanswered review plan; it is never written by this service. */
  pendingQuestion(): RestorePlan | null {
    return this.pending;
  }

  /** Dismisses the question without touching any Floor setting or kept file. */
  dismiss(): void {
    this.pending = null;
  }

  /** Applies only explicitly chosen rows and stops after a refusal or an uncertain write. */
  async restoreChosen(
    identifiers: readonly string[],
    apply: (identifier: string, value: unknown) => Promise<SettingsChangeResult>,
  ): Promise<RecoveryRunResult> {
    const selected = new Set(identifiers);
    const plan = this.pending;
    if (!plan) return { results: [] };
    const results: RecoveryWriteResult[] = [];
    let stoppedAt: string | undefined;
    for (const entry of plan.toWrite) {
      if (!selected.has(entry.identifier)) continue;
      const status = await apply(entry.identifier, entry.value);
      results.push({ identifier: entry.identifier, status });
      if (status === "refused" || status === "unknown") {
        stoppedAt = entry.identifier;
        break;
      }
    }
    return { results, ...(stoppedAt === undefined ? {} : { stoppedAt }) };
  }
}
