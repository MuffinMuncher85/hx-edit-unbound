import { describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  decideSettingsRecovery,
  parseSettingsBackup,
  planSettingsRestore,
  recoveryRestorePlan,
} from "../../src/domain/backend/firmware/settingsRecovery";
import { prepareSettingChange } from "../../src/domain/backend/firmware/settingsChange";
import { groupSettings } from "../../src/domain/backend/firmware/settingsReading";
import { FloorSettingsFiles } from "../../src/main/services/floor/FloorSettingsFiles";
import { FloorSettingsRecoveryService } from "../../src/main/services/floor/FloorSettingsRecoveryService";
import type { SettingsReading, SettingsRow } from "../../src/shared/types/floorSettings";

function row(identifier: string, overrides: Partial<SettingsRow> = {}): SettingsRow {
  return {
    identifier,
    group: "Unbound",
    page: "Page 1",
    order: 0,
    label: identifier,
    rawValue: 1,
    displayValue: "1",
    changed: true,
    permission: "writable-number",
    range: { min: 0, max: 3 },
    ...overrides,
  };
}

const reading: SettingsReading = {
  connectionId: "floor",
  readAt: "2026-12-30T12:00:00.000Z",
  status: "current",
  groups: groupSettings([row("ok"), row("ro", { permission: "read-only" })]),
};

describe("settings change safety", () => {
  it("refuses a change when the value read immediately before writing differs from what the player saw", () => {
    expect(prepareSettingChange(row("ok"), 1, 2, 3)).toEqual({ ok: false, reason: "stale" });
    expect(prepareSettingChange(row("ok"), 1, 1, 1)).toEqual({ ok: false, reason: "unchanged" });
    expect(prepareSettingChange(row("ok"), 1, 1, 4)).toEqual({ ok: false, reason: "out-of-range" });
    expect(prepareSettingChange(row("ok"), 1, 1, 3)).toEqual({ ok: true });
  });

  it("never makes a read-only row writable through a change request", () => {
    expect(prepareSettingChange(row("ro", { permission: "read-only" }), 1, 1, 2)).toEqual({
      ok: false,
      reason: "read-only",
    });
  });
});

describe("settings backup and restore planning", () => {
  it("parses version 1, keeps values and rejects a newer or malformed file", () => {
    const parsed = parseSettingsBackup({
      kind: "hx-unbound-floor-settings",
      format: 1,
      settings: { ok: { value: 2 } },
    });
    expect(parsed.ok).toBe(true);
    expect(parseSettingsBackup({ kind: "hx-unbound-floor-settings", format: 2, settings: {} })).toEqual({
      ok: false,
      reason: "newer",
    });
    expect(parseSettingsBackup({ kind: "hx-unbound-floor-settings", format: 1, settings: { bad: {} } })).toEqual({
      ok: false,
      reason: "invalid",
    });
    if (!parsed.ok) return;
    expect(planSettingsRestore(parsed.backup, reading)).toMatchObject({
      toWrite: [{ identifier: "ok", value: 2 }],
      skip: [],
    });
  });

  it("skips unsupported, read-only and out-of-range entries without clamping them", () => {
    const parsed = parseSettingsBackup({
      kind: "hx-unbound-floor-settings",
      format: 1,
      settings: { missing: { value: 2 }, ro: { value: 2 }, ok: { value: 9 } },
    });
    if (!parsed.ok) throw new Error("expected valid file");
    const plan = planSettingsRestore(parsed.backup, reading);
    expect(plan.toWrite).toEqual([]);
    expect(plan.skip.map((item) => item.reason)).toEqual(["unsupported", "invalid", "out-of-range"]);
  });

  it("restores only the player's own kept rows after a fresh reading", () => {
    const backup = parseSettingsBackup({
      kind: "hx-unbound-floor-settings",
      format: 1,
      settings: { ok: { value: 3 } },
    });
    if (!backup.ok) throw new Error("expected valid file");
    const kept = {
      format: 1 as const,
      capturedAt: "2026-12-30",
      sourceFirmware: "f",
      userOwned: ["ok"],
      values: { ok: 3, ro: 2 },
    };
    expect(recoveryRestorePlan(kept, reading).toWrite).toEqual([{ identifier: "ok", value: 3 }]);
  });

  it("round-trips settings files atomically and does not mutate an unreadable backup", async () => {
    const folder = await mkdtemp(path.join(tmpdir(), "hx-settings-"));
    try {
      const files = new FloorSettingsFiles();
      const target = path.join(folder, "backup.json");
      await files.writeBackup(target, { version: 1, values: { ok: 2 } });
      expect((await files.readBackup(target)).ok).toBe(true);
      const damaged = path.join(folder, "damaged.json");
      await writeFile(damaged, "{not json");
      expect(await files.readBackup(damaged)).toEqual({ ok: false, reason: "invalid" });
      expect(await readFile(damaged, "utf8")).toBe("{not json");
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("asks Main's dialog for settings paths and treats cancellation as no path", async () => {
    const files = new FloorSettingsFiles();
    const dialog = {
      showOpenDialog: async () => ({ canceled: false, filePaths: ["/tmp/backup.json"] }),
      showSaveDialog: async () => ({ canceled: true }),
    };
    expect(await files.chooseBackup(dialog)).toBe("/tmp/backup.json");
    expect(await files.chooseBackupPath(dialog)).toBeNull();
  });

  it("detects a likely post-install reset and returns only an opt-in restore plan", () => {
    const kept = {
      format: 1 as const,
      capturedAt: "2026-12-30",
      sourceFirmware: "f",
      userOwned: [],
      values: { custom: 3 },
    };
    const resetReading: SettingsReading = {
      ...reading,
      groups: groupSettings([row("custom", { rawValue: 0, defaultValue: 0, changed: false })]),
    };
    expect(decideSettingsRecovery(kept, resetReading)).toMatchObject({
      status: "reset",
      plan: { toWrite: [{ identifier: "custom", value: 3 }] },
    });
    expect(decideSettingsRecovery(kept, reading).status).toBe("kept");
  });

  it("reads the kept copy through the startup recovery service without writing", async () => {
    const folder = await mkdtemp(path.join(tmpdir(), "hx-settings-"));
    try {
      const files = new FloorSettingsFiles();
      const keptPath = path.join(folder, "floor-settings.json");
      await files.writeKept(keptPath, {
        format: 1,
        capturedAt: "2026-12-30",
        sourceFirmware: "f",
        userOwned: [],
        values: { custom: 3 },
      });
      const resetReading: SettingsReading = {
        ...reading,
        groups: groupSettings([row("custom", { rawValue: 0, defaultValue: 0, changed: false })]),
      };
      expect(await new FloorSettingsRecoveryService(files).inspect(keptPath, resetReading)).toMatchObject({
        status: "reset",
      });
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("offers a startup recovery plan, applies only chosen rows and stops on an uncertain write", async () => {
    const folder = await mkdtemp(path.join(tmpdir(), "hx-settings-"));
    try {
      const files = new FloorSettingsFiles();
      const keptPath = path.join(folder, "floor-settings.json");
      await files.writeKept(keptPath, {
        format: 1,
        capturedAt: "2026-12-30",
        sourceFirmware: "f",
        userOwned: [],
        values: { custom: 3, second: 2 },
      });
      const resetReading: SettingsReading = {
        ...reading,
        groups: groupSettings([
          row("custom", { rawValue: 0, defaultValue: 0, changed: false }),
          row("second", { rawValue: 0, defaultValue: 0, changed: false }),
        ]),
      };
      const service = new FloorSettingsRecoveryService(files);
      expect((await service.startup(keptPath, async () => resetReading)).status).toBe("reset");
      expect(service.pendingQuestion()?.toWrite).toHaveLength(2);
      const calls: string[] = [];
      const applied = await service.restoreChosen(["custom"], async (identifier) => {
        calls.push(identifier);
        return "confirmed";
      });
      expect(applied.results).toEqual([{ identifier: "custom", status: "confirmed" }]);
      expect(calls).toEqual(["custom"]);
      const stopped = await service.restoreChosen(["custom", "second"], async (identifier) => {
        calls.push(identifier);
        return identifier === "custom" ? "unknown" : "confirmed";
      });
      expect(stopped.stoppedAt).toBe("custom");
      expect(stopped.results).toHaveLength(1);
      expect(calls).toEqual(["custom", "custom"]);
      service.dismiss();
      expect(service.pendingQuestion()).toBeNull();
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
});
