// Main-only settings adapter. One change reads the current row, checks the value the player saw, writes once and
// reads the group again; only a fresh matching read is reported as confirmed.

import { prepareSettingChange, type SettingsChangeCheck } from "../../../domain/backend/firmware/settingsChange";
import type { SettingsWorkerParams } from "../../../domain/backend/firmware/workerProtocol";
import type {
  SettingsChangeOutcome,
  SettingsChangeResult,
  SettingsReading,
  SettingsRow,
} from "../../../shared/types/floorSettings";

/** The device-facing operations the worker needs; a live Floor or the offline simulator can provide them. */
export interface FloorSettingsPort {
  read(): Promise<SettingsReading>;
  write(settingId: string, value: unknown): Promise<"confirmed" | "refused" | "unknown">;
}

export interface FloorSettingsWorkerResult {
  status: SettingsChangeResult;
  reading?: SettingsReading;
  outcome?: SettingsChangeOutcome;
  detail?: string;
}

/** Finds one row in the current reading without guessing a missing value. */
function settingRow(reading: SettingsReading, settingId: string): SettingsRow | undefined {
  return reading.groups.flatMap((group) => group.rows).find((row) => row.identifier === settingId);
}

/** Returns the reason for a rejected change, or null when it can proceed to the write. */
function refusalText(check: SettingsChangeCheck): string | null {
  if (check.ok) return null;
  if (check.reason === "unchanged") return null;
  if (check.reason === "stale") return "The value changed on the Floor before the change could be sent.";
  if (check.reason === "read-only") return "This Floor setting can only be changed on the Floor.";
  if (check.reason === "out-of-range") return "The chosen value is outside this setting's range.";
  if (check.reason === "invalid-choice") return "The chosen value is not one of this setting's choices.";
  return "The chosen value is not valid for this setting.";
}

/** Executes the read-change-read settings workflow for one Floor connection. */
export class FloorSettingsWorker {
  constructor(private readonly port: FloorSettingsPort) {}

  /** Reads the full settings tables and reports whether the result is a current, usable reading. */
  async read(): Promise<FloorSettingsWorkerResult> {
    const reading = await this.port.read();
    if (reading.status === "current") return { status: "confirmed", reading };
    return { status: "refused", reading, detail: reading.reason ?? "The Floor settings could not be read." };
  }

  /** Applies one explicit row change and returns the Floor's actual reading after the attempt. */
  async change(params: SettingsWorkerParams): Promise<FloorSettingsWorkerResult> {
    if (params.settingId === undefined || params.value === undefined || params.expectedValue === undefined) {
      return { status: "refused", detail: "A setting change needs the row, its shown value and the chosen value." };
    }
    const before = await this.port.read();
    if (before.status !== "current") {
      return { status: "refused", reading: before, detail: before.reason ?? "The Floor settings are not current." };
    }
    const row = settingRow(before, params.settingId);
    if (!row) {
      return { status: "refused", reading: before, detail: "That setting is not present in the current reading." };
    }
    const check = prepareSettingChange(row, params.expectedValue, row.rawValue, params.value);
    if (!check.ok) return this.checkResult(before, row, params, check);
    const written = await this.port.write(params.settingId, params.value);
    return this.afterWrite(params, written);
  }

  /** Converts a pre-write validation result without sending anything. */
  private checkResult(
    reading: SettingsReading,
    row: SettingsRow,
    params: SettingsWorkerParams,
    check: SettingsChangeCheck,
  ): FloorSettingsWorkerResult {
    const status: SettingsChangeResult = check.ok === false && check.reason === "unchanged" ? "unchanged" : "refused";
    const reason = refusalText(check) ?? undefined;
    return {
      status,
      reading,
      outcome: {
        settingId: params.settingId ?? "",
        requestedValue: params.value,
        status,
        row,
        reading,
        ...(reason === undefined ? {} : { reason }),
      },
      ...(reason === undefined ? { detail: "This setting already has that value." } : { detail: reason }),
    };
  }

  /** Reads back after the write and only reports confirmed when the requested row has the intended value. */
  private async afterWrite(
    params: SettingsWorkerParams,
    written: "confirmed" | "refused" | "unknown",
  ): Promise<FloorSettingsWorkerResult> {
    const reading = await this.port.read();
    const row = reading.status === "current" ? settingRow(reading, params.settingId ?? "") : undefined;
    const status = this.afterStatus(written, reading, row, params.value);
    const reason = this.afterReason(status);
    const outcome: SettingsChangeOutcome = {
      settingId: params.settingId ?? "",
      requestedValue: params.value,
      status,
      row,
      reading,
      ...(reason === undefined ? {} : { reason }),
    };
    return { status, reading, outcome, ...(reason === undefined ? {} : { detail: reason }) };
  }

  /** Classifies a write and its fresh read-back using the contract's distinct outcome names. */
  private afterStatus(
    written: "confirmed" | "refused" | "unknown",
    reading: SettingsReading,
    row: SettingsRow | undefined,
    value: unknown,
  ): SettingsChangeResult {
    if (reading.status !== "current") return written === "refused" ? "refused" : "unknown";
    if (row === undefined) return "unknown";
    if (row.rawValue === value) return "confirmed";
    if (written === "refused") return "refused";
    if (written === "unknown") return "unknown";
    return "refused";
  }

  /** Gives the player the actual reason for a non-confirmed result. */
  private afterReason(status: SettingsChangeResult): string | undefined {
    if (status === "confirmed") return undefined;
    if (status === "unknown")
      return "The write may have reached the Floor; the settings were read again and are shown.";
    if (status === "refused") return "The Floor refused the change or kept its own value; nothing else was written.";
    return "No change was needed.";
  }
}
