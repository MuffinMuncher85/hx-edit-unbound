import { describe, expect, it } from "vitest";

import { FloorSettingsRecoveryView } from "../../src/renderer/workbench/services/FloorSettingsRecoveryService";
import { groupSettings } from "../../src/domain/backend/firmware/settingsReading";
import type { RestorePlan, SettingsReading, SettingsRow } from "../../src/shared/types/floorSettings";

function row(identifier: string, rawValue: unknown): SettingsRow {
  return {
    identifier,
    group: "Preferences",
    page: "Page 1",
    order: 1,
    label: identifier,
    rawValue,
    displayValue: String(rawValue),
    defaultValue: 0,
    changed: rawValue !== 0,
    permission: "writable-number",
    range: { min: 0, max: 3 },
  };
}

function reading(): SettingsReading {
  return {
    connectionId: "c1",
    readAt: "2026-12-30T12:00:00.000Z",
    status: "current",
    groups: groupSettings([row("first", 1), row("second", 2)]),
  };
}

function plan(): RestorePlan {
  return {
    toWrite: [
      { identifier: "first", value: 3 },
      { identifier: "second", value: 0 },
    ],
    skip: [{ identifier: "other", reason: "unsupported" }],
    currentReadingAt: "2026-12-30T12:00:00.000Z",
  };
}

describe("recovery dialog view model", () => {
  it("shows a backup restore review with eligible rows ticked and only chosen rows retained", () => {
    const view = new FloorSettingsRecoveryView();
    view.showBackup({ version: 1, values: { first: 3, second: 0, other: 1 } }, reading());
    expect(view.getSnapshot()).toMatchObject({ mode: "backup", selected: ["first", "second"] });
    view.toggle("second");
    expect(view.chosenPlan()?.toWrite).toEqual([{ identifier: "first", value: 3 }]);
    expect(view.getSnapshot().plan?.skip).toEqual([{ identifier: "other", reason: "unsupported" }]);
  });

  it("starts a post-install question unticked until the player chooses rows", () => {
    const view = new FloorSettingsRecoveryView();
    view.showReset(plan());
    expect(view.getSnapshot().selected).toEqual([]);
    expect(view.chosenPlan()?.toWrite).toEqual([]);
    view.toggle("first");
    expect(view.chosenPlan()?.toWrite).toEqual([{ identifier: "first", value: 3 }]);
    view.complete([{ identifier: "first", status: "confirmed" }]);
    expect(view.getSnapshot().mode).toBe("done");
    expect(view.getSnapshot().results).toHaveLength(1);
    view.close();
    expect(view.getSnapshot()).toEqual({ mode: null, backup: null, plan: null, selected: [], results: [] });
  });
});
