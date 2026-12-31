import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { CaptureMigrationFiles } from "../../src/main/services/floor/CaptureMigrationFiles";
import { CaptureMigrationService, migrationCanResume } from "../../src/main/services/floor/CaptureMigrationService";
import type { StoreEntry } from "../../src/shared/types/floorCapture";
import type { MigrationRow } from "../../src/shared/types/floorCaptureIdentity";

let folder: string | undefined;
afterEach(async () => {
  if (folder) await rm(folder, { recursive: true, force: true });
  folder = undefined;
});

const jobRow = (state: MigrationRow["state"]): MigrationRow => ({
  captureId: "cap",
  version: "original",
  identity: "id",
  fromIrSlot: 2,
  toStoreNumber: 2,
  preflight: "planned",
  state,
  detail: "",
});

describe("capture migration coordinator", () => {
  it("emits running and verified job states and reports resume eligibility", async () => {
    folder = await mkdtemp(path.join(tmpdir(), "hx-migration-service-"));
    const entries: StoreEntry[] = [];
    const messages: unknown[] = [];
    const service = new CaptureMigrationService(
      new CaptureMigrationFiles(folder),
      {
        list: async () => entries,
        upload: async (row) => {
          entries.push({ number: 2, kind: row.version, name: "Amp", identity: "id" });
          return { ok: true, number: 2 };
        },
      },
      (message) => messages.push(message),
    );
    const record = { format: 2 as const, id: "job", connectionId: "floor", rows: [jobRow("pending")] };
    expect(migrationCanResume(record)).toBe(true);
    const result = await service.start(record, async () => ({ name: "Amp", data: new Uint8Array([1]) }));
    expect(result.rows[0]?.state).toBe("verified");
    expect(migrationCanResume(result)).toBe(false);
    expect(messages[0]).toMatchObject({ type: "captureMigration", job: { running: true, canStop: true } });
    expect(messages.at(-1)).toMatchObject({ type: "captureMigration", job: { running: false, canResume: false } });
    expect(service.stop()).toBe(false);
  });

  it("refuses two migrations at once", async () => {
    folder = await mkdtemp(path.join(tmpdir(), "hx-migration-service-"));
    let release: (() => void) | undefined;
    const service = new CaptureMigrationService(new CaptureMigrationFiles(folder), {
      list: async () => [],
      upload: async () => ({ ok: true, number: 2 }),
    });
    const record = { format: 2 as const, id: "job", connectionId: "floor", rows: [jobRow("pending")] };
    const first = service.start(record, async () => {
      await new Promise<void>((done) => {
        release = done;
      });
      return { name: "Amp", data: new Uint8Array([1]) };
    });
    await Promise.resolve();
    await expect(service.start(record, async () => null)).rejects.toThrow("already running");
    release?.();
    await first;
  });

  it("keeps a format-1 record readable but requires re-planning before execution", async () => {
    folder = await mkdtemp(path.join(tmpdir(), "hx-migration-service-"));
    const service = new CaptureMigrationService(new CaptureMigrationFiles(folder), {
      list: async () => [],
      upload: async () => ({ ok: true, number: 2 }),
    });
    const record = { format: 1 as const, id: "job", connectionId: "floor", rows: [jobRow("pending")] };
    await expect(service.start(record, async () => ({ name: "Amp", data: new Uint8Array([1]) }))).rejects.toThrow(
      "Re-plan",
    );
  });
});
