"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { createBridge } = require("../build/preload/bridge");
const { IPC_CHANNELS } = require("../build/shared/ipc/channels");

function recorder(responses = {}) {
  const calls = [];
  const invoke = async (channel, payload) => {
    calls.push({ channel, payload });
    return Object.prototype.hasOwnProperty.call(responses, channel) ? responses[channel] : [];
  };
  return { calls, invoke };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test("postMessage sends the page action over IPC and delivers its messages", async () => {
  const response = [{ type: "state", state: { blocks: [] } }];
  const { calls, invoke } = recorder({ [IPC_CHANNELS.command]: response });
  const bridge = createBridge({ baseUrl: "http://127.0.0.1:9999", invoke });
  const got = [];
  bridge.webview.addEventListener("message", (event) => got.push(event.data));
  bridge.webview.postMessage(JSON.stringify({ name: "set", value: { key: "Drive", value: 3 } }));
  await tick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].channel, IPC_CHANNELS.command);
  assert.deepEqual(calls[0].payload, { name: "set", value: { key: "Drive", value: 3 } });
  assert.deepEqual(got, response);
});

test("actions are sent one at a time, in order", async () => {
  const order = [];
  const invoke = async (channel, payload) => {
    if (channel !== IPC_CHANNELS.command) return [];
    order.push(payload.name);
    await new Promise((resolve) => setTimeout(resolve, order.length === 1 ? 15 : 0));
    return [];
  };
  const bridge = createBridge({ baseUrl: "http://127.0.0.1:9999", invoke });
  bridge.webview.postMessage(JSON.stringify({ name: "first" }));
  bridge.webview.postMessage(JSON.stringify({ name: "second" }));
  await bridge.action({ name: "third" });
  assert.deepEqual(order, ["first", "second", "third"]);
});

test("choose requests go to the app and what it returns reaches the page", async () => {
  const { calls, invoke } = recorder({ [IPC_CHANNELS.choose]: [{ type: "library", library: { rows: [] } }] });
  const bridge = createBridge({ baseUrl: "http://127.0.0.1:9999", invoke });
  const got = [];
  bridge.webview.addEventListener("message", (event) => got.push(event.data));
  bridge.webview.postMessage(JSON.stringify({ name: "choose", value: { kind: "nam" } }));
  await tick();
  assert.deepEqual(calls, [{ channel: IPC_CHANNELS.choose, payload: { kind: "nam" } }]);
  assert.deepEqual(got, [{ type: "library", library: { rows: [] } }]);
});

test("dropped files go to the app and its messages reach the page", async () => {
  const { calls, invoke } = recorder({ [IPC_CHANNELS.drop]: [{ type: "state" }] });
  const bridge = createBridge({ baseUrl: "http://127.0.0.1:9999", invoke });
  const got = [];
  bridge.webview.addEventListener("message", (event) => got.push(event.data));
  await bridge.dropFiles("captures", ["/tmp/Plexi.nam", "", null]);
  assert.deepEqual(calls, [{ channel: IPC_CHANNELS.drop, payload: { kind: "captures", paths: ["/tmp/Plexi.nam"] } }]);
  assert.deepEqual(got, [{ type: "state" }]);
});

test("a failed drop reports a notice instead of a crash", async () => {
  const bridge = createBridge({
    baseUrl: "http://127.0.0.1:9999",
    invoke: async () => {
      throw new Error("disk full");
    },
  });
  const got = [];
  bridge.webview.addEventListener("message", (event) => got.push(event.data));
  assert.deepEqual(await bridge.dropFiles("irs", []), []);
  await bridge.dropFiles("irs", ["/tmp/cab.wav"]);
  assert.equal(got[0].type, "notice");
  assert.match(got[0].text, /disk full/);
});

test("boot asks the session over IPC for the state once the page has loaded", async () => {
  const boot = [{ type: "catalog", catalog: {} }];
  const { calls, invoke } = recorder({ [IPC_CHANNELS.boot]: boot });
  const bridge = createBridge({ baseUrl: "http://127.0.0.1:9999", invoke });
  const got = [];
  bridge.webview.addEventListener("message", (event) => got.push(event.data));
  await bridge.boot();
  assert.equal(calls[0].channel, IPC_CHANNELS.boot);
  assert.deepEqual(got, boot);
});

test("the live banner reads its status and reloads boot over IPC", async () => {
  const status = { live: true, name: "Test Preset", changed: true };
  const boot = [{ type: "state" }];
  const { calls, invoke } = recorder({
    [IPC_CHANNELS.liveStatus]: status,
    [IPC_CHANNELS.boot]: boot,
  });
  const bridge = createBridge({ baseUrl: "http://127.0.0.1:9999", invoke });
  const got = [];
  bridge.webview.addEventListener("message", (event) => got.push(event.data));
  assert.deepEqual(await bridge.liveStatus(), status);
  assert.deepEqual(await bridge.reloadBoot(), boot);
  assert.deepEqual(
    calls.map((call) => call.channel),
    [IPC_CHANNELS.liveStatus, IPC_CHANNELS.boot],
  );
  assert.deepEqual(got, []);
});

test("the Focus view is another page of the same session: a demoNavigate message moves the window there and back", async () => {
  const { invoke } = recorder({ [IPC_CHANNELS.command]: [{ type: "demoNavigate", href: "/focus" }] });
  const bridge = createBridge({ baseUrl: "http://127.0.0.1:9999", invoke });
  const moved = [],
    got = [];
  const previous = global.window;
  global.window = { location: { assign: (href) => moved.push(href) } };
  try {
    bridge.webview.addEventListener("message", (event) => got.push(event.data));
    bridge.webview.postMessage(JSON.stringify({ name: "menu", value: "focus" }));
    await tick();
  } finally {
    global.window = previous;
  }
  assert.deepEqual(moved, ["http://127.0.0.1:9999/focus"]); // (/focus: Focus Mode's own page, same session)
  assert.deepEqual(got, []); // (the page is replaced: the page itself is not handed it)
});

test("messages from the app menus are delivered like the session's own", () => {
  const bridge = createBridge({ baseUrl: "http://127.0.0.1:9999", invoke: async () => [] });
  const got = [];
  bridge.webview.addEventListener("message", (event) => got.push(event.data));
  bridge.deliver([{ type: "notice", text: "Preset JSON exporté." }]);
  assert.deepEqual(got, [{ type: "notice", text: "Preset JSON exporté." }]);
});

test("a session that stops answering becomes a notice, not a crash", async () => {
  const failing = async () => {
    throw new Error("connect ECONNREFUSED");
  };
  const bridge = createBridge({ baseUrl: "http://127.0.0.1:9999", invoke: failing });
  const got = [];
  bridge.webview.addEventListener("message", (event) => got.push(event.data));
  bridge.webview.postMessage(JSON.stringify({ name: "undo" }));
  await bridge.action({ name: "undo" });
  assert.ok(got.length >= 1);
  assert.ok(got.every((message) => message.type === "notice"));
});

test("malformed posts are ignored", () => {
  const { calls, invoke } = recorder();
  const bridge = createBridge({ baseUrl: "http://127.0.0.1:9999", invoke });
  assert.doesNotThrow(() => {
    bridge.webview.postMessage("not json");
    bridge.webview.postMessage(JSON.stringify({ value: 1 }));
    bridge.webview.postMessage(null);
  });
  assert.deepEqual(calls, []);
});

test("a failed boot request becomes a notice with its detail", async () => {
  const bridge = createBridge({
    baseUrl: "http://127.0.0.1:9999",
    invoke: async () => {
      throw new Error("no handler registered");
    },
  });
  const got = [];
  bridge.webview.addEventListener("message", (event) => got.push(event.data));
  await bridge.boot();
  assert.equal(got[0].type, "notice");
  assert.match(got[0].text, /no handler registered/);
});

test("boot does not parse a non-list response as state", async () => {
  const bridge = createBridge({
    baseUrl: "http://127.0.0.1:9999",
    invoke: async () => ({ unexpected: true }),
  });
  const got = [];
  bridge.webview.addEventListener("message", (event) => got.push(event.data));
  assert.deepEqual(await bridge.boot(), []);
  assert.deepEqual(got, []);
});
