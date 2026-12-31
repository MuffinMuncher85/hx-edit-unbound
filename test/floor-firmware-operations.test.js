// Verifies that an ordinary editor ask and a typed firmware operation never overlap in the worker client queue.

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const { LiveSessionWorkerClient } = require("../build/main/services/LiveSessionWorkerClient");
const { FirmwareOperationService } = require("../build/main/services/floor/FirmwareOperationService");

const STUB = path.resolve(__dirname, "unit", "fixtures", "live-worker-stub.mjs");

function maxInTurn(messages) {
  const notice = messages.find((message) => message.type === "notice");
  assert.ok(notice);
  return JSON.parse(notice.text).max;
}

test("an editor ask and a firmware operation are serialized and the session remains usable", async () => {
  const worker = new LiveSessionWorkerClient(STUB);
  try {
    await worker.open({ resources: "/res", rendererRoot: "/renderer" });
    const operations = new FirmwareOperationService({ send: (request) => worker.firmware(request) });
    const [messages, operation] = await Promise.all([
      worker.handle({ name: "turn", value: 1 }),
      operations.capabilities(),
    ]);
    assert.equal(maxInTurn(messages), 1);
    assert.equal(operation.state, "confirmed");
    assert.deepEqual(operation.value, { status: "unavailable", reason: "stub" });
    assert.equal(maxInTurn(await worker.handle({ name: "turn", value: 2 })), 1);
  } finally {
    await worker.close();
  }
});
