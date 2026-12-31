// Simulated version-change execution: context invalidation, real read-back and a blocked plan that writes nothing.

const assert = require("node:assert/strict");
const test = require("node:test");

const { VersionChangeWorker } = require("../build/main/services/floor/VersionChangeWorker");
const { VersionChangeService } = require("../build/main/services/floor/VersionChangeService");

function makePlan(overrides = {}) {
  return {
    presetId: "0:1",
    blockId: "amp-1",
    currentVersion: "light16",
    targetVersion: "light14",
    currentSnapshot: "s1",
    snapshots: [
      { snapshotId: "s1", snapshotName: "Clean", effectiveAmpNumber: 1, needsWrite: true },
      { snapshotId: "s2", snapshotName: "Solo", effectiveAmpNumber: 2, needsWrite: false },
    ],
    modelControllers: [{ kind: "exp-1" }],
    blockers: [],
    writesAllowed: true,
    expectedRevision: "rev-1",
    expectedLoadContext: "load-1",
    ...overrides,
  };
}

function fakePort() {
  let context = {
    presetId: "0:1",
    revision: "rev-1",
    loadContext: "load-1",
    snapshotId: "s0",
    snapshotEdits: "recall",
  };
  let version = "light16";
  const snapshots = { s1: 4, s2: 2 };
  const controllers = { "exp-1": 1 };
  const writes = [];
  return {
    writes,
    port: {
      context: () => context,
      readVersion: () => version,
      writeVersion: (_id, next) => {
        writes.push(`version:${next}`);
        version = next;
        return { ok: true };
      },
      readSnapshotAmp: (id) => snapshots[id] ?? null,
      writeSnapshotAmp: (id, next) => {
        writes.push(`snapshot:${id}:${next}`);
        snapshots[id] = next;
        return { ok: true };
      },
      readController: (kind) => controllers[kind] ?? null,
      writeController: (kind, next) => {
        writes.push(`controller:${kind}:${next}`);
        controllers[kind] = next;
        return { ok: true };
      },
      recall: (id) => {
        writes.push(`recall:${id}`);
        return true;
      },
    },
    setContext: (next) => {
      context = next;
    },
    snapshot: (id) => snapshots[id],
  };
}

test("a context change during the first write cancels later steps and still recalls the start snapshot", () => {
  const fake = fakePort();
  const writeVersion = fake.port.writeVersion;
  fake.port.writeVersion = (id, next) => {
    const written = writeVersion(id, next);
    fake.setContext({ ...fake.port.context(), revision: "rev-2" });
    return written;
  };
  const result = new VersionChangeWorker().run(makePlan(), true, fake.port);
  assert.equal(result.outcomes[0].state, "confirmed");
  assert.equal(result.outcomes[1].state, "cancelled");
  assert.equal(fake.writes.includes("snapshot:s1:1"), false);
  assert.equal(fake.writes.includes("recall:s0"), true);
});

test("a blocked plan performs no write and no coordinator message claims success", () => {
  const fake = fakePort();
  const messages = [];
  const service = new VersionChangeService(undefined, (message) => messages.push(message));
  const result = service.execute(
    makePlan({ writesAllowed: false, blockers: [{ kind: "discard", snapshots: ["Clean", "Solo"] }] }),
    true,
    fake.port,
  );
  assert.equal(result.canPutBack, false);
  assert.equal(fake.writes.length, 0);
  assert.equal(messages.at(-1).type, "versionChange");
  assert.equal(messages.at(-1).result.outcomes[0].state, "refused");
});

test("a confirmed change reads back the version and snapshot amp and exposes put-back values", () => {
  const fake = fakePort();
  const result = new VersionChangeWorker().run(makePlan(), true, fake.port);
  assert.deepEqual(
    result.outcomes.map((item) => item.state),
    ["confirmed", "confirmed", "confirmed"],
  );
  assert.equal(fake.snapshot("s1"), 1);
  assert.deepEqual(result.putBack, {
    version: "light16",
    snapshots: [{ snapshotId: "s1", ampNumber: 4 }],
    controllers: [],
  });
});
