// Device-facing settings port for the live Floor. It reads the firmware-described Unbound settings through the
// editor service, preserves unrelated pack-word fields on a change, and refuses a value that changed before writing.

import type { LiveSessionService } from "../../../domain/backend/live";
import { settingsTableFromFloorIdentity } from "../../../domain/backend/firmware/capabilities";
import { checkSettingValue } from "../../../domain/backend/firmware/settingsChange";
import {
  settingValue,
  settingsReadingFromTable,
  shownSettings,
  withSettingValue,
  type SettingsTableRead,
  type UnboundSetting,
  type UnboundSettingsTable,
} from "../../../domain/backend/firmware/settingsTable";
import type { SettingsReading, SettingsRow } from "../../../shared/types/floorSettings";
import { CMD_READ_SETTING, CMD_WRITE_SETTING, K_SETTING_ID, K_VALUE } from "../../../domain/backend/usb/constants";
import { isUsbMap, mapGet, usbMap } from "../../../domain/backend/usb/types";
import type { FloorSettingsPort } from "./FloorSettingsWorker";

/** Uses the session editor's real identify bytes and its one-setting read/write commands. */
export class LiveFloorSettingsPort implements FloorSettingsPort {
  private table: UnboundSettingsTable | null = null;
  private reading: SettingsReading | null = null;

  constructor(private readonly session: Pick<LiveSessionService, "editor" | "syncEpoch">) {}

  /** Reads every value its shown settings share and reports a current or honestly unavailable reading. */
  async read(): Promise<SettingsReading> {
    const state = settingsTableFromFloorIdentity(this.session.editor.info());
    if (state.state !== "valid") {
      this.clear();
      return unavailable(this.session.syncEpoch, state);
    }
    try {
      const words = this.readWords(state.table);
      const reading = settingsReadingFromTable(this.session.syncEpoch, new Date().toISOString(), state.table, words);
      this.table = state.table;
      this.reading = reading;
      return reading;
    } catch (error) {
      this.clear();
      return {
        connectionId: this.session.syncEpoch,
        readAt: new Date().toISOString(),
        groups: [],
        status: "unavailable",
        reason: "The Floor's settings could not be read: " + (error instanceof Error ? error.message : String(error)),
      };
    }
  }

  /** Rechecks the pack word, preserves its other fields, then makes exactly one write attempt. */
  async write(settingId: string, value: unknown): Promise<"confirmed" | "refused" | "unknown"> {
    const previous = this.reading;
    const table = this.table;
    if (!previous || !table) return "refused";
    const previousRow = findRow(previous, settingId);
    const setting = findSetting(table, settingId);
    if (!previousRow || !setting) return "refused";
    const fresh = await this.read();
    const freshRow = fresh.status === "current" ? findRow(fresh, settingId) : undefined;
    if (!freshRow || freshRow.rawValue !== previousRow.rawValue) return "refused";
    if (typeof value !== "number" || !Number.isInteger(value)) return "refused";
    if (!checkSettingValue(freshRow, value).ok) return "refused";
    const rawWord = this.readWord(setting.word);
    if (settingValue(setting, rawWord) !== freshRow.rawValue) return "refused";
    const next = withSettingValue(setting, rawWord, value);
    if (next === null) return "refused";
    try {
      this.channel().request(
        CMD_WRITE_SETTING,
        usbMap([
          [K_SETTING_ID, setting.word],
          [K_VALUE, next],
        ]),
      );
      return "confirmed";
    } catch {
      return "unknown";
    }
  }

  /** Reads the distinct pack words used by the settings the build shows. */
  private readWords(table: UnboundSettingsTable): Map<number, unknown> {
    const words = new Map<number, unknown>();
    for (const setting of shownSettings(table)) {
      if (words.has(setting.word)) continue;
      words.set(setting.word, this.readWord(setting.word));
    }
    return words;
  }

  /** Reads one pack word and rejects a missing or non-numeric answer instead of showing a made-up default. */
  private readWord(id: number): number {
    const reply = this.channel().request(CMD_READ_SETTING, usbMap([[K_SETTING_ID, id]]));
    if (!isUsbMap(reply)) throw new Error("the Floor returned no readable settings reply");
    const echoed = mapGet(reply, K_SETTING_ID);
    if (echoed !== undefined && echoed !== id) throw new Error("the Floor returned a value for another setting " + id);
    const value = mapGet(reply, K_VALUE);
    if (typeof value !== "number" || !Number.isInteger(value))
      throw new Error("the Floor returned no readable value for pack word " + id);
    return value;
  }

  /** Clears a previous current reading so it cannot be reused as evidence after a failed read. */
  private clear(): void {
    this.table = null;
    this.reading = null;
  }

  /** Returns the editor service channel this session owns, never a second connection. */
  private channel() {
    const channel = this.session.editor.editor;
    if (!channel) throw new Error("the Editor settings channel is unavailable");
    return channel;
  }
}

/** Builds the typed unavailable reading for a missing, malformed or newer settings table. */
function unavailable(connectionId: string, state: SettingsTableRead): SettingsReading {
  const reason =
    state.state === "newer"
      ? "Update HX Edit Unbound to read this Floor's settings."
      : state.state === "invalid"
        ? "The Floor's settings table could not be read."
        : "This firmware has no readable settings table.";
  return {
    connectionId,
    readAt: new Date().toISOString(),
    groups: [],
    status: state.state === "newer" ? "newer" : state.state === "invalid" ? "malformed" : "unavailable",
    reason,
  };
}

/** Finds one row by its stable identifier. */
function findRow(reading: SettingsReading, identifier: string): SettingsRow | undefined {
  return reading.groups.flatMap((group) => group.rows).find((row) => row.identifier === identifier);
}

/** Maps a row identifier back to the firmware setting it names. */
function findSetting(table: UnboundSettingsTable, identifier: string): UnboundSetting | undefined {
  return [...table.settings.values()].find(
    (setting) => `0x${setting.vid.toString(16).toUpperCase().padStart(2, "0")}` === identifier,
  );
}
