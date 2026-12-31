"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { APP_ORIGIN, createAppProtocol } = require("../build/main/services/AppProtocolService");

function renderer(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-app-protocol-"));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  return root;
}

function protocol(files, overrides = {}) {
  const root = renderer(files);
  return {
    root,
    handle: createAppProtocol({
      rendererRoot: root,
      bootConfig: { demo: true, live: false },
      localApi: { handle: async () => new Response("Not found", { status: 404 }) },
      ...overrides,
    }),
  };
}

test("the app protocol serves the renderer and its boot config", async () => {
  const { handle } = protocol({
    "workbench.html": "<title>Workbench</title>",
    "focus_view.html": "<title>Focus Mode</title>",
    "static/css/workbench.css": "body{}",
  });
  const index = await handle(new Request(`${APP_ORIGIN}/`));
  assert.equal(index.status, 200);
  assert.match(index.headers.get("content-type"), /text\/html/);
  assert.match(index.headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal(await index.text(), "<title>Workbench</title>");
  assert.equal(await (await handle(new Request(`${APP_ORIGIN}/focus`))).text(), "<title>Focus Mode</title>");
  assert.equal(await (await handle(new Request(`${APP_ORIGIN}/static/css/workbench.css`))).text(), "body{}");

  const boot = await handle(new Request(`${APP_ORIGIN}/api/boot.js`));
  assert.equal(await boot.text(), 'window.__HX_BOOT__ = {"demo":true,"live":false};\n');
  assert.match(boot.headers.get("content-type"), /javascript/);
});

test("the app protocol serves API and asset routes from the in-process host", async () => {
  const calls = [];
  const localApi = {
    handle: async (request) => {
      calls.push({
        url: new URL(request.url).pathname,
        method: request.method,
        body: request.method === "GET" ? "" : await request.text(),
      });
      return new Response('{"ok":true}', { status: 200, headers: { "Content-Type": "application/json" } });
    },
  };
  const { handle } = protocol({}, { localApi });
  await handle(new Request(`${APP_ORIGIN}/api/boot`));
  await handle(
    new Request(`${APP_ORIGIN}/api/action?x=1`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"name":"tempo","value":120}',
    }),
  );
  await handle(new Request(`${APP_ORIGIN}/assets/models/a.png`));
  assert.deepEqual(
    calls.map((call) => [call.url, call.method]),
    [
      ["/api/boot", "GET"],
      ["/api/action", "POST"],
      ["/assets/models/a.png", "GET"],
    ],
  );
  assert.equal(calls[1].body, '{"name":"tempo","value":120}');
});

test("the app protocol refuses files outside the renderer and unknown routes", async () => {
  const { root, handle } = protocol({ "workbench.html": "page" });
  fs.writeFileSync(path.join(root, "secret.txt"), "not for the page");
  for (const target of ["/missing.html", "/..%2fsecret.txt", "/static/img/..%2f..%2f..%2fsecret.txt"]) {
    assert.equal((await handle(new Request(`${APP_ORIGIN}${target}`))).status, 404, target);
  }
  assert.equal((await handle(new Request("hxapp://other/"))).status, 404);
  assert.equal((await handle(new Request(`${APP_ORIGIN}/`, { method: "POST" }))).status, 405);
});

test("HEAD returns the renderer headers without a body", async () => {
  const { handle } = protocol({ "workbench.html": "page" });
  const response = await handle(new Request(`${APP_ORIGIN}/`, { method: "HEAD" }));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/html/);
  assert.equal(await response.text(), "");
});
