import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { CaptureMigrationWorker } from "../../src/main/services/floor/CaptureMigrationWorker";
import { CaptureMigrationFiles } from "../../src/main/services/floor/CaptureMigrationFiles";
import type { StoreEntry } from "../../src/shared/types/floorCapture";
import type { MigrationRow } from "../../src/shared/types/floorCaptureIdentity";

let folder: string | undefined;
afterEach(async () => {
  if (folder) await rm(folder, { recursive: true, force: true });
  folder = undefined;
});

const row = (state: MigrationRow["state"], slot: number): MigrationRow => ({
  captureId: `cap-${slot}`,
  version: "original",
  identity: `id-${slot}`,
  fromIrSlot: slot,
  toStoreNumber: slot,
  preflight: "planned",
  state,
  detail: "",
});

function record(rows: MigrationRow[]) {
  return { format: 1 as const, id: "job", connectionId: "floor", rows };
}

describe("resumable capture migration worker", () => {
  it("re-reads before a row, saves a backup, uploads and verifies the new entry", async () => {
    folder = await mkdtemp(path.join(tmpdir(), "hx-migration-worker-"));
    const entries: StoreEntry[] = [];
    let reads = 0;
    let uploads = 0;
    const worker = new CaptureMigrationWorker(new CaptureMigrationFiles(folder), {
      list: async () => {
        reads += 1;
        return entries;
      },
      upload: async (item) => {
        uploads += 1;
        entries.push({
          number: item.toStoreNumber ?? 0,
          kind: item.version,
          name: item.captureId,
          identity: item.identity ?? "",
        });
        return { ok: true, number: item.toStoreNumber ?? 0 };
      },
    });
    const result = await worker.run(record([row("pending", 4)]), async () => ({
      name: "Amp",
      data: new Uint8Array([1]),
    }));
    expect(result.rows[0]?.state).toBe("verified");
    expect(reads).toBe(2);
    expect(uploads).toBe(1);
    expect((await new CaptureMigrationFiles(folder).loadJob("job"))?.rows[0]?.state).toBe("verified");
  });

  it("skips a verified row on resume and stops before work after an aborted signal", async () => {
    folder = await mkdtemp(path.join(tmpdir(), "hx-migration-worker-"));
    let uploads = 0;
    const worker = new CaptureMigrationWorker(new CaptureMigrationFiles(folder), {
      list: async () => [],
      upload: async () => {
        uploads += 1;
        return { ok: true, number: 1 };
      },
    });
    const verified = row("verified", 1);
    const pending = row("pending", 2);
    const aborted = new AbortController();
    aborted.abort();
    const result = await worker.run(
      record([verified, pending]),
      async () => ({ name: "Amp", data: new Uint8Array([1]) }),
      aborted.signal,
    );
    expect(result.rows[0]?.state).toBe("verified");
    expect(result.rows[1]?.state).toBe("stopped");
    expect(uploads).toBe(0);
  });

  it("blocks a conflicting occupied number before backing up or uploading", async () => {
    folder = await mkdtemp(path.join(tmpdir(), "hx-migration-worker-"));
    let uploads = 0;
    let reads = 0;
    const worker = new CaptureMigrationWorker(new CaptureMigrationFiles(folder), {
      list: async () => {
        reads += 1;
        return [{ number: 3, kind: "full", name: "Full", identity: "other" }];
      },
      upload: async () => {
        uploads += 1;
        return { ok: true, number: 3 };
      },
    });
    const result = await worker.run(record([row("pending", 3)]), async () => ({
      name: "Amp",
      data: new Uint8Array([1]),
    }));
    expect(result.rows[0]?.state).toBe("blocked");
    expect(result.rows[0]?.detail).toContain("another capture");
    expect(reads).toBe(1);
    expect(uploads).toBe(0);
  });
});
