"use strict";

// The real thing: workbench_demo.py started the way the app starts it, then spoken to over HTTP. Skipped
// when this machine has no Python with msgpack and Pillow, or no HX Edit 3.82 resources to build the catalog from
// (set HX_EDIT_UNBOUND_PYTHON / HX_EDIT_UNBOUND_RESOURCES to point the test at them).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const paths = require("../build/main/services/paths");
const { BackendProcessManager: Backend } = require("../build/main/services/BackendProcessManager");

const resources = paths.findResources();
const runtime = paths.resolvePython({ packaged: false });
const root = paths.backendRoot({ packaged: false });
const script = paths.backendScript({ packaged: false });
const missing = !resources
  ? "no HX Edit 3.82 resources"
  : !runtime.command
    ? "no Python with msgpack and Pillow"
    : !fs.existsSync(script)
      ? `no backend at ${script}`
      : null;

function monoWav(samples) {
  const data = Buffer.alloc(samples.length * 4);
  samples.forEach((value, index) => data.writeFloatLE(value, index * 4));
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(3, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(48000, 24);
  header.writeUInt32LE(192000, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(32, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

test("the Workbench backend serves the API but not the renderer", { skip: missing || false }, async () => {
  const backend = new Backend({
    command: runtime.command,
    args: ["-E", "-s", "-B", "-u", script, "--port", "0", "--resources", resources],
    cwd: root,
    env: { HX_EDIT_UNBOUND_RENDERER: paths.rendererRoot({ packaged: false }) },
  });
  try {
    const ready = await backend.start({ timeoutMs: 120000 });
    assert.match(ready.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);

    assert.equal((await fetch(ready.url)).status, 404, "the renderer comes from Electron, not the API server");
    const config = await (await fetch(new URL("/api/config", ready.url))).json();
    assert.deepEqual(config, { demo: true, live: false });

    const boot = await (await fetch(new URL("/api/boot", ready.url))).json();
    assert.equal(boot[0].type, "catalog");
    assert.ok(boot.some((message) => message.type === "state"));

    const action = await (
      await fetch(new URL("/api/action", ready.url), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "tempo", value: 120 }),
      })
    ).json();
    assert.ok(Array.isArray(action));
    const state = action.find((message) => message.type === "state");
    assert.equal(state.state.tempo, 120);

    const impulse = await (
      await fetch(new URL("/api/library/ir?name=Smoke%20IR.wav", ready.url), {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: monoWav([0.1, -0.1, 0.2, -0.2]),
      })
    ).json();
    assert.ok(impulse.some((message) => message.type === "state"));
    assert.match(
      impulse.find((message) => message.type === "notice").text,
      /Smoke IR was added to the demo IRs in slot/,
    );

    const capture = await (
      await fetch(new URL("/api/library/capture?name=Smoke.nam", ready.url), {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: Buffer.from('{"architecture":"WaveNet","config":{},"weights":[0.0]}'),
      })
    ).json();
    assert.ok(capture.some((message) => message.type === "state"));

    const bootAgain = await (await fetch(new URL("/api/boot", ready.url))).json();
    const fresh = bootAgain.find((message) => message.type === "state").state;
    assert.ok(fresh.irs.some((item) => item.name === "Smoke IR"));
    assert.ok(fresh.captures.some((item) => item.name === "Smoke"));
  } finally {
    await backend.stop();
  }
});
