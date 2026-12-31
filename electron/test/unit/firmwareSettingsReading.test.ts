import { describe, expect, it } from "vitest";

import {
  changedOnly,
  editableRows,
  groupSettings,
  isWritableSetting,
} from "../../src/domain/backend/firmware/settingsReading";
import type { SettingsReading, SettingsRow } from "../../src/shared/types/floorSettings";

function row(overrides: Partial<SettingsRow>): SettingsRow {
  return {
    identifier: "x",
    group: "Preferences",
    page: "Page 1",
    order: 0,
    label: "Example",
    rawValue: 1,
    displayValue: "On",
    changed: false,
    permission: "writable-choice",
    ...overrides,
  };
}

function reading(rows: SettingsRow[], status: SettingsReading["status"] = "current"): SettingsReading {
  return { connectionId: "floor-1", readAt: "2026-12-30T12:00:00.000Z", status, groups: groupSettings(rows) };
}

describe("settings reading classification", () => {
  it("keeps floor grouping and ordering, including an unknown new page", () => {
    const groups = groupSettings([
      row({ identifier: "b", group: "Future", page: "Powercab", order: 2 }),
      row({ identifier: "a", group: "Future", page: "Powercab", order: 1 }),
    ]);
    expect(groups[0]?.title).toBe("Future");
    expect(groups[0]?.pages).toEqual(["Powercab"]);
    expect(groups[0]?.rows.map((item) => item.identifier)).toEqual(["a", "b"]);
  });

  it("changed-only removes defaults without removing groups that still have changes", () => {
    const groups = changedOnly(
      groupSettings([
        row({ identifier: "default", changed: false }),
        row({ identifier: "custom", changed: true, order: 1 }),
        row({ identifier: "other", group: "Empty", changed: false }),
      ]),
    );
    expect(groups.map((group) => group.title)).toEqual(["Preferences"]);
    expect(groups[0]?.rows.map((item) => item.identifier)).toEqual(["custom"]);
  });

  it("does not make read-only, missing, unknown or future values editable", () => {
    for (const permission of ["read-only", "missing", "unknown", "future", "invalid"] as const) {
      expect(isWritableSetting(row({ permission }))).toBe(false);
    }
    expect(isWritableSetting(row({ permission: "writable-number", range: { min: 0, max: 10 } }))).toBe(true);
    expect(editableRows(reading([row({}), row({ identifier: "ro", permission: "read-only" })]))).toHaveLength(1);
  });

  it("makes an unavailable or historical reading non-actionable", () => {
    expect(editableRows(reading([row({})], "unavailable"))).toEqual([]);
    expect(editableRows(reading([row({})], "newer"))).toEqual([]);
  });
});
