// Startup-side settings recovery: read the application-owned kept copy and return a decision/plan.
// This service never writes Floor settings; the player must explicitly choose the offered restore.

import type { SettingsReading } from "../../../shared/types/floorSettings";
import {
  decideSettingsRecovery,
  type SettingsRecoveryDecision,
} from "../../../domain/backend/firmware/settingsRecovery";
import type { FloorSettingsFiles } from "./FloorSettingsFiles";

/** Produces an automatic-reset offer from the kept copy without issuing any write. */
export class FloorSettingsRecoveryService {
  constructor(private readonly files: FloorSettingsFiles) {}

  /** Reads the kept record and classifies the current reading; invalid/missing records offer nothing. */
  async inspect(keptPath: string, reading: SettingsReading): Promise<SettingsRecoveryDecision> {
    const kept = await this.files.readKept(keptPath);
    return decideSettingsRecovery(kept, reading);
  }
}
