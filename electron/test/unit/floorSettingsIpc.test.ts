import { describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { FloorSettingsIpcController } from "../../src/main/ipc/FloorSettingsIpcController";
import { IpcRouter } from "../../src/main/ipc/IpcRouter";
import { FloorSettingsFiles } from "../../src/main/services/floor/FloorSettingsFiles";
import { profileSettingsReading } from "../fixtures/floor-firmware/FloorSimulator";

function setup(
  dialog: {
    showOpenDialog: () => Promise<{ canceled: boolean; filePaths: string[] }>;
    showSaveDialog: () => Promise<{ canceled: boolean; filePath?: string }>;
  },
  dataFolder = "",
) {
  const window = { isDestroyed: () => false, webContents: { send: () => undefined } };
  let handler: ((event: unknown, request: unknown) => Promise<unknown>) | null = null;
  const router = new IpcRouter({
    ipcMain: {
      handle: (_channel: string, callback: (...args: never[]) => unknown) => {
        handler = callback as (event: unknown, request: unknown) => Promise<unknown>;
      },
    } as never,
    getMainWindow: () => window,
    getKeyWindow: () => null,
  });
  new FloorSettingsIpcController(() => window, dialog, dataFolder, new FloorSettingsFiles()).register(router);
  return {
    call: async (request: unknown) => {
      if (!handler) throw new Error("settings handler was not registered");
      return handler({ sender: window.webContents }, request);
    },
  };
}

describe("settings file IPC", () => {
  it("exports a backup only after the save dialog and rejects malformed requests", async () => {
    const folder = await mkdtemp(path.join(tmpdir(), "hx-settings-ipc-"));
    try {
      const target = path.join(folder, "backup.json");
      const app = setup({
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
        showSaveDialog: async () => ({ canceled: false, filePath: target }),
      });
      const invalid = await app.call({ do: "backup" });
      expect(invalid).toMatchObject({ ok: false });
      const result = await app.call({ do: "backup", reading: profileSettingsReading("settings-valid") });
      expect(result).toMatchObject({ ok: true });
      const written = JSON.parse(await readFile(target, "utf8")) as { kind: string; settings: Record<string, unknown> };
      expect(written.kind).toBe("hx-unbound-floor-settings");
      expect(written.settings["tap-tempo-led"]).toBeDefined();
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("returns a reviewed restore plan and a recovery plan without writing Floor settings", async () => {
    const folder = await mkdtemp(path.join(tmpdir(), "hx-settings-ipc-"));
    try {
      const backup = path.join(folder, "backup.json");
      const files = new FloorSettingsFiles();
      await files.writeBackup(backup, { version: 1, values: { "tap-tempo-led": true } });
      const app = setup({
        showOpenDialog: async () => ({ canceled: false, filePaths: [backup] }),
        showSaveDialog: async () => ({ canceled: true }),
      });
      const reading = profileSettingsReading("settings-valid");
      const restored = (await app.call({ do: "restore", reading })) as {
        ok: boolean;
        plan?: unknown;
        backup?: unknown;
      };
      expect(restored.ok).toBe(true);
      expect(restored.backup).toBeDefined();
      expect(restored.plan).toBeDefined();
      await files.writeKept(path.join(folder, "floor-settings.json"), {
        format: 1,
        capturedAt: "2026-12-30",
        sourceFirmware: "f",
        userOwned: [],
        values: { "tap-tempo-led": false },
      });
      const reset = profileSettingsReading("settings-valid");
      const row = reset.groups.flatMap((group) => group.rows).find((item) => item.identifier === "tap-tempo-led");
      if (!row) throw new Error("fixture row missing");
      row.rawValue = true;
      row.defaultValue = true;
      row.changed = false;
      const recoveryApp = setup(
        {
          showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
          showSaveDialog: async () => ({ canceled: true }),
        },
        folder,
      );
      const recovery = (await recoveryApp.call({ do: "recovery", reading: reset })) as { ok: boolean; plan?: unknown };
      expect(recovery.ok).toBe(true);
      expect(recovery.plan).toMatchObject({ toWrite: [{ identifier: "tap-tempo-led", value: false }] });
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
});
