import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { CaptureMigrationFiles } from "../../src/main/services/floor/CaptureMigrationFiles";

let folder: string | undefined;

afterEach(async () => {
  if (folder) await rm(folder, { recursive: true, force: true });
  folder = undefined;
});

describe("migration safety files", () => {
  it("writes the capture copy before a job record can reference it and keeps ids inside the folder", async () => {
    folder = await mkdtemp(path.join(tmpdir(), "hx-migration-"));
    const files = new CaptureMigrationFiles(folder);
    const target = await files.backupCapture("../bad", "amp/one", new Uint8Array([4, 5, 6]));
    expect(target.startsWith(path.join(folder, "Migration"))).toBe(true);
    expect([...(await readFile(target))]).toEqual([4, 5, 6]);
    const record = { format: 1 as const, id: "job", connectionId: "floor", rows: [] };
    await files.saveJob(record);
    expect(await files.loadJob("job")).toEqual(record);
    expect(await files.loadJob("missing")).toBeNull();
  });
});
