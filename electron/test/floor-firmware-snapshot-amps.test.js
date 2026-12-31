// Simulated snapshot-amplifier plans and execution without a physical Floor.

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  ampChoicesForBlock,
  planCopySnapshotAmp,
  planDisableSnapshotAmps,
  planSingleSnapshotAmp,
} = require("../build/domain/backend/firmware/snapshotAmpPlan");
const { SnapshotAmpWorker } = require("../build/main/services/floor/SnapshotAmpWorker");
const { parseSnapshotAmpRequest } = require("../build/main/services/floor/SnapshotAmpService");

const EXPECTED = { presetId: "0:1", loadContext: "live-1", startingSnapshotId: "s1" };

function fakePort(values, options = {}) {
  const calls = [];
  let context = { presetId: "0:1", loadContext: "live-1", snapshotId: "s1" };
  return {
    calls,
    values,
    context: () => context,
    snapshotIds: () => Object.keys(values),
    readAmp: (id) => (id in values ? values[id] : null),
    writeAmp: (id, amp) => {
      calls.push([id, amp]);
      if (options.unknown === id) return { ok: false, outcome: "unknown", detail: "The reply was lost." };
      values[id] = amp;
      if (options.changeAfterFirst) context = { ...context, presetId: "0:2" };
      return { ok: true };
    },
    recall: (id) => {
      calls.push(["recall", id]);
      context = { ...context, snapshotId: id };
      return true;
    },
  };
}

const assignments = [
  { snapshotId: "s1", snapshotName: "Clean", ampNumber: 1 },
  { snapshotId: "s2", snapshotName: "Solo", ampNumber: 2 },
  { snapshotId: "s3", snapshotName: "Lead", ampNumber: 2 },
];

test("all/copy/off plans change only the intended snapshots", () => {
  assert.deepEqual(planSingleSnapshotAmp("s1", "s2", 3, assignments).writes, [{ snapshotId: "s2", ampNumber: 3 }]);
  const copy = planCopySnapshotAmp(["s1", "s2", "s2"], 2);
  assert.deepEqual(copy.affectedSnapshots, ["s1", "s2"]);
  const off = planDisableSnapshotAmps(2, "s2", assignments);
  assert.deepEqual(off.writes, [{ snapshotId: "s1", ampNumber: 2 }]);
  assert.equal(planCopySnapshotAmp(["s1", "s2"], 2).requiresConfirmation, true);
});

test("only compatible versions are offered and a Full has no compatible Lite choice", () => {
  const candidates = [
    { assetId: "a", ampNumber: 1, label: "Local 14", version: "light14", onFloor: false },
    { assetId: "b", ampNumber: 2, label: "Floor 16", version: "light16", onFloor: true },
    { assetId: "c", ampNumber: 3, label: "Full", version: "full", onFloor: true },
  ];
  assert.deepEqual(
    ampChoicesForBlock("HD2_AmpNAMLite16", candidates).map((item) => item.ampNumber),
    [2, 1],
  );
  assert.deepEqual(
    ampChoicesForBlock("HD2_AmpNAMA2Full", candidates).map((item) => item.ampNumber),
    [3],
  );
});

test("copy writes verify read-back, use multiple steps and return put-back rows", () => {
  const port = fakePort({ s1: 1, s2: 2, s3: 2 });
  const plan = planCopySnapshotAmp(["s2", "s3"], 4);
  const result = new SnapshotAmpWorker().run(plan, EXPECTED, true, port);
  assert.deepEqual(
    result.outcomes.map((item) => item.state),
    ["confirmed", "confirmed"],
  );
  assert.equal(result.multiStep, true);
  assert.equal(result.canPutBack, true);
  assert.deepEqual(result.putBack, [
    { snapshotId: "s2", ampNumber: 2 },
    { snapshotId: "s3", ampNumber: 2 },
  ]);
  assert.deepEqual(
    result.outcomes.map((item) => item.ampNumber),
    [4, 4],
  );
  assert.deepEqual(port.calls.at(-1), ["recall", "s1"]);
});

test("a multi-snapshot copy refuses without confirmation and a discard-like context change stops after one", () => {
  const refusedPort = fakePort({ s1: 1, s2: 2, s3: 2 });
  const plan = planCopySnapshotAmp(["s2", "s3"], 4);
  const refused = new SnapshotAmpWorker().run(plan, EXPECTED, false, refusedPort);
  assert.deepEqual(
    refused.outcomes.map((item) => item.state),
    ["refused", "refused"],
  );
  assert.deepEqual(refusedPort.calls, []);
  const changedPort = fakePort({ s1: 1, s2: 2, s3: 2 }, { changeAfterFirst: true });
  const changed = new SnapshotAmpWorker().run(plan, EXPECTED, true, changedPort);
  assert.deepEqual(
    changed.outcomes.map((item) => item.state),
    ["confirmed", "cancelled"],
  );
});

test("Snapshot Edits Discard refuses a multi-snapshot amp job before any write", () => {
  const port = fakePort({ s1: 1, s2: 2, s3: 2 });
  const plan = planCopySnapshotAmp(["s2", "s3"], 4);
  const result = new SnapshotAmpWorker().run(plan, { ...EXPECTED, snapshotEdits: "discard" }, true, port);
  assert.deepEqual(
    result.outcomes.map((item) => item.state),
    ["refused", "refused"],
  );
  assert.deepEqual(port.calls, []);
});

test("disabling Amp per snapshot only writes differing snapshots and requests accept typed plans", () => {
  const plan = planDisableSnapshotAmps(2, "s2", assignments);
  const port = fakePort({ s1: 1, s2: 2, s3: 2 });
  const result = new SnapshotAmpWorker().run(plan, EXPECTED, true, port);
  assert.deepEqual(
    result.outcomes.map((item) => item.snapshotId),
    ["s1"],
  );
  const request = parseSnapshotAmpRequest({
    ...EXPECTED,
    dsp: 0,
    id: "block0",
    plan: { ...plan, restoreSnapshotId: "s2" },
  });
  assert.equal(request.plan.writes.length, 1);
  assert.equal(request.plan.requiresConfirmation, false);
  assert.equal(parseSnapshotAmpRequest({ plan }), null);
});
