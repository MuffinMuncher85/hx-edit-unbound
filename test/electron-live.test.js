"use strict";

// The unpackaged live-fixture Electron smoke: no physical Floor is needed. The fixture is selected only when the app
// is not packaged, so this exercises the same session/API/page path the live host uses without the USB hardware.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");

const ROOT = path.resolve(__dirname, "..");
const RES = process.env.HX_EDIT_RES;
const RENDERER = path.join(ROOT, "build", "renderer", "workbench.html");
const hasDisplay = process.platform !== "linux" || !!process.env.DISPLAY || !!process.env.WAYLAND_DISPLAY;
const skip =
  !RES || !fs.existsSync(path.join(RES, "HelixModelDefs.bin"))
    ? "no HX Edit 3.82 resources (set HX_EDIT_RES to run the live fixture smoke)"
    : !fs.existsSync(RENDERER)
      ? "the renderer build is absent (run npm run build first)"
      : !hasDisplay
        ? "no display is available to launch Electron"
        : false;

async function freePort() {
  const net = require("node:net");
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(0));
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

async function waitFor(check, timeoutMs = 15000) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await delay(150);
  }
  throw last || new Error("timed out waiting for Electron");
}

async function stop(child) {
  if (!child || child.exitCode !== null) return;
  child.kill("SIGTERM");
  for (const deadline = Date.now() + 3000; Date.now() < deadline;) {
    if (child.exitCode !== null) return;
    await delay(100);
  }
  child.kill("SIGKILL");
}

test("Electron boots the live fixture, reports live status and opens the Floor/Level surfaces", { skip }, async () => {
  const electronPath = require("electron");
  const port = await freePort();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "hx-electron-live-"));
  const config = path.join(workspace, "config");
  const local = path.join(workspace, "local");
  fs.mkdirSync(config, { recursive: true });
  fs.mkdirSync(local, { recursive: true });
  const env = {
    ...process.env,
    HOME: workspace,
    USERPROFILE: workspace,
    XDG_CONFIG_HOME: config,
    LOCALAPPDATA: local,
    HX_EDIT_UNBOUND_RESOURCES: RES,
    HX_EDIT_RES: RES,
    HX_UNBOUND_LIVE_FIXTURE: "1",
  };
  delete env.HX_UNBOUND_TS_DEMO;
  const args = [".", `--remote-debugging-port=${port}`];
  if (process.platform === "linux") args.push("--no-sandbox");
  const child = spawn(electronPath, args, { cwd: ROOT, env, stdio: "ignore" });
  let ws;
  try {
    const target = await waitFor(async () => {
      const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
      return list.find((page) => page.type === "page" && page.url.startsWith("hxapp://app"));
    });
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });
    const errors = [];
    let id = 0;
    const pending = new Map();
    ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id && pending.has(message.id)) {
        pending.get(message.id)(message);
        pending.delete(message.id);
      }
      if (message.method === "Runtime.exceptionThrown") {
        errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
      }
      if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
        errors.push(message.params.args.map((arg) => arg.value || arg.description).join(" "));
      }
    });
    const send = (method, params = {}) =>
      new Promise((resolve) => {
        const next = ++id;
        pending.set(next, resolve);
        ws.send(JSON.stringify({ id: next, method, params }));
      });
    const evaluate = async (expression) => {
      const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      return result.result?.result?.value;
    };
    await send("Runtime.enable");
    await waitFor(() => evaluate('document.title === "Workbench" && document.querySelectorAll(".tile").length > 0'));
    assert.equal(await evaluate("window.__HX_BOOT__.demo"), false);
    assert.equal(await evaluate("window.__HX_BOOT__.live"), true);
    assert.deepEqual(await evaluate("fetch('/api/live').then((r) => r.json())"), {
      live: true,
      name: "Fixture Floor",
      changed: false,
    });
    await evaluate(
      `[...document.querySelectorAll('#rail button')].find(button => button.textContent.trim().startsWith('Floor look')).click()`,
    );
    await waitFor(() => evaluate('!!document.querySelector(".flpanel")'));
    assert.match(await evaluate("document.body.innerText"), /Art packs|Floor look/);
    await evaluate(
      `[...document.querySelectorAll('#rail button')].find(button => button.textContent.trim() === 'Levels').click()`,
    );
    await waitFor(() => evaluate('!!document.querySelector(".lvl")'));
    await evaluate('window.hxApi.postMessage(JSON.stringify({name:"menu", value:"focus"}))');
    await waitFor(() => evaluate('location.pathname === "/focus" && !!document.querySelector(".scene")'));
    assert.match(await evaluate("document.body.innerText"), /Focus|DSP/);
    assert.deepEqual(errors, []);
  } finally {
    try {
      ws?.close();
    } catch {
      /* the app may already be closing */
    }
    await stop(child);
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});
