// Simulated migration stop/resume: a stopped job keeps verified rows and does not upload them again.

const assert = require("node:assert/strict");
const test = require("node:test");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const path = require("node:path");

const { CaptureMigrationFiles } = require("../build/main/services/floor/CaptureMigrationFiles");
const { CaptureMigrationService, migrationCanResume } = require("../build/main/services/floor/CaptureMigrationService");

function jobRecord() {
  return {
    format: 2,
    id: "job-1",
    connectionId: "connection-1",
    rows: [1, 2, 3].map((number) => ({
      captureId: `capture-${number}`,
      version: "original",
      identity: `identity-${number}`,
      fromIrSlot: number,
      toStoreNumber: number,
      preflight: "planned",
      state: "pending",
      detail: "",
    })),
  };
}

test("stopping after one verified row resumes the remaining rows without uploading it again", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "hx-migration-"));
  try {
    const entries = [];
    const uploads = [];
    const store = {
      list: async () => entries.map((entry) => ({ ...entry })),
      upload: async (row, data) => {
        uploads.push(row.toStoreNumber);
        entries.push({
          number: row.toStoreNumber,
          kind: row.version,
          identity: row.identity,
          name: row.captureId,
          size: data.byteLength,
        });
        return { ok: true, number: row.toStoreNumber };
      },
    };
    const service = new CaptureMigrationService(new CaptureMigrationFiles(folder), store);
    let stopAfterFirst = true;
    const first = await service.start(jobRecord(), async (row) => {
      if (stopAfterFirst) {
        stopAfterFirst = false;
        service.stop();
      }
      return { name: row.captureId, data: Uint8Array.from([1, row.toStoreNumber]) };
    });
    assert.equal(first.rows[0].state, "verified");
    assert.equal(first.rows[1].state, "stopped");
    assert.equal(migrationCanResume(first), true);
    assert.deepEqual(uploads, [1]);
    const resumed = await service.start(first, async (row) => ({
      name: row.captureId,
      data: Uint8Array.from([1, row.toStoreNumber]),
    }));
    assert.deepEqual(
      resumed.rows.map((row) => row.state),
      ["verified", "verified", "verified"],
    );
    assert.deepEqual(uploads, [1, 2, 3]);
    assert.equal(migrationCanResume(resumed), false);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
