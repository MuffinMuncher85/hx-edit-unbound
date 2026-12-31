// Worker-level capture-store integration over a stateful fake librarian channel, without USB or player data.

const assert = require("node:assert/strict");
const test = require("node:test");

const { requiredCaptureStorage } = require("../build/domain/backend/firmware/capturePlacement");
const { crc32 } = require("../build/domain/backend/firmware/crc32");
const { FirmwareWorkerHost } = require("../build/main/workers/FirmwareWorkerHost");

function reply(entries) {
  return new Map(entries);
}

function entry(number, kind) {
  return reply([
    [11, number],
    [5, kind],
    [8, "Amp"],
    [9, new Uint8Array([number])],
  ]);
}

function storeChannel(interruptAfterCommit = false) {
  const stored = new Map();
  const payloads = new Map();
  let gate = false;
  let stage = null;
  let interruptNext = false;
  const channel = {
    request: (_command, params) => {
      if (interruptNext) {
        interruptNext = false;
        throw new Error("the link was lost after COMMIT");
      }
      const map = params;
      const op = map.get(1);
      if (op === 0)
        return reply([
          [1, 2],
          [2, 128],
          [3, 1],
          [4, 960],
          [5, true],
          [6, 128 - stored.size],
          [14, gate ? 1 : 0],
        ]);
      if (op === 1) {
        const start = Number(map.get(2) ?? 0);
        return reply([
          [1, stored.size],
          [2, [...stored.values()].slice(start, start + 16)],
        ]);
      }
      if (op === 0x48) {
        gate = map.get(13) === 1;
        return reply([[14, gate ? 1 : 0]]);
      }
      if (op === 2) {
        let idx = Number(map.get(11));
        if (idx < 1) for (idx = 1; stored.has(idx); idx += 1) {}
        stage = { token: map.get(2), idx, kind: map.get(5), name: map.get(8), cid: map.get(9), chunks: [] };
        return reply([
          [11, idx],
          [4, 960],
        ]);
      }
      if (op === 3 && stage) {
        stage.chunks.push(map.get(4));
        return reply([]);
      }
      if (op === 4 && stage) {
        const data = stage.chunks.flatMap((chunk) => [...chunk]);
        const current = stage;
        payloads.set(current.idx, Uint8Array.from(data));
        stored.set(
          current.idx,
          reply([
            [11, current.idx],
            [5, current.kind],
            [8, current.name],
            [9, current.cid],
            [6, data.length],
            [7, crc32(Uint8Array.from(data))],
          ]),
        );
        stage = null;
        interruptNext = interruptAfterCommit;
        return reply([]);
      }
      if (op === 5) {
        stage = null;
        return reply([]);
      }
      if (op === 6) {
        stored.delete(Number(map.get(11)));
        payloads.delete(Number(map.get(11)));
        return reply([]);
      }
      if (op === 7) {
        const data = payloads.get(Number(map.get(11)));
        if (!data) return new Uint8Array();
        return data.slice(Number(map.get(3)), Number(map.get(3)) + Number(map.get(12)));
      }
      throw new Error("unexpected store request " + String(op));
    },
  };
  return channel;
}

function session(info, channel) {
  return {
    syncEpoch: "sim-connection",
    editor: { info: () => info, librarian: channel, port: { link: { product: 0x4248 } } },
  };
}

function identify(store, blocks = [[380, 3600]]) {
  return new Map([["fmt", 1], ["blocks", blocks], ...(store ? [["store", store]] : [])]);
}

async function capabilities(host, info) {
  const response = await host.handle(session(info, undefined), { id: 1, method: "capabilities" });
  assert.equal(response.ok, true);
  assert.equal(response.result, "confirmed");
  return response.value;
}

test("no-store firmware keeps the existing User IR workflow", async () => {
  const state = await capabilities(new FirmwareWorkerHost(), identify());
  assert.equal(state.status, "current");
  assert.deepEqual(state.capabilities.captureStore, { mode: "none", kinds: [] });
  assert.equal(requiredCaptureStorage(state, "original").kind, "ir-slot");
});

test("a Full-only store selects storage per capture kind", async () => {
  const state = await capabilities(
    new FirmwareWorkerHost(),
    identify({ fmt: 2, kinds: [1] }, [
      [380, 3600],
      [383, 100],
    ]),
  );
  assert.equal(state.capabilities.captureStore.mode, "full-only");
  assert.equal(requiredCaptureStorage(state, "full").kind, "store");
  assert.equal(requiredCaptureStorage(state, "original").kind, "ir-slot");
});

test("all supported kinds round-trip through the worker with read-back confirmation", async () => {
  const host = new FirmwareWorkerHost();
  const channel = storeChannel();
  const live = session(identify({ fmt: 2, kinds: [1, 2, 3] }), channel);
  const upload = await host.handle(live, {
    id: 10,
    method: "capture-store",
    params: { action: "upload", kind: "original", name: "Amp", data: new Uint8Array([1, 2, 3]) },
  });
  assert.deepEqual(upload, { id: 10, ok: true, result: "confirmed", value: 1 });
  const listed = await host.handle(live, { id: 11, method: "capture-store", params: { action: "list" } });
  assert.equal(listed.ok, true);
  assert.equal(listed.value.entries.length, 1);
  const read = await host.handle(live, { id: 12, method: "capture-store", params: { action: "read", number: 1 } });
  assert.deepEqual([...read.value], [1, 2, 3]);
  const identity = listed.value.entries[0].identity;
  const replace = await host.handle(live, {
    id: 13,
    method: "capture-store",
    params: { action: "replace", number: 1, kind: "original", name: "Amp", data: new Uint8Array([4, 5]) },
  });
  assert.equal(replace.result, "confirmed");
  const afterReplace = await host.handle(live, { id: 14, method: "capture-store", params: { action: "list" } });
  assert.equal(afterReplace.value.entries[0].kind, "original");
  const identityAfterReplace = afterReplace.value.entries[0].identity;
  const removed = await host.handle(live, {
    id: 15,
    method: "capture-store",
    params: { action: "delete", number: 1, expectedIdentity: identityAfterReplace },
  });
  assert.equal(removed.result, "confirmed");
  assert.notEqual(identityAfterReplace, identity);
});

test("an interrupted commit is unknown and a fresh list resolves the outcome", async () => {
  const host = new FirmwareWorkerHost();
  const channel = storeChannel(true);
  const live = session(identify({ fmt: 2, kinds: [1, 2, 3] }), channel);
  const upload = await host.handle(live, {
    id: 20,
    method: "capture-store",
    params: { action: "upload", kind: "original", name: "Amp", data: new Uint8Array([7, 8]) },
  });
  assert.equal(upload.result, "unknown");
  const listed = await host.handle(live, {
    id: 21,
    method: "capture-store",
    params: { action: "list" },
  });
  assert.equal(listed.ok, true);
  assert.equal(listed.value.entries.length, 1);
});

test("a delayed firmware operation holds the queue and the session is usable afterward", async () => {
  const host = new FirmwareWorkerHost();
  const live = session(identify({ fmt: 2, kinds: [1, 2, 3] }), storeChannel());
  const originalResponse = host.response.bind(host);
  let release;
  const pending = new Promise((done) => {
    release = done;
  });
  let first = true;
  host.response = async (...args) => {
    if (first) {
      first = false;
      await pending;
    }
    return originalResponse(...args);
  };
  const delayed = host.handle(live, { id: 30, method: "capabilities" });
  await new Promise((resolve) => setImmediate(resolve));
  const listed = host.handle(live, { id: 31, method: "capture-store", params: { action: "list" } });
  release();
  const [firstAnswer, secondAnswer] = await Promise.all([delayed, listed]);
  assert.equal(firstAnswer.result, "confirmed");
  assert.equal(secondAnswer.result, "confirmed");
  const again = await host.handle(live, { id: 32, method: "capture-store", params: { action: "info" } });
  assert.equal(again.result, "confirmed");
});
