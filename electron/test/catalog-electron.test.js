"use strict";

// Synthetic Electron smoke for the managed catalog: the source is imported once, deleted, then the app is
// launched and restarted without any HX Edit location or resource environment and still shows the Workbench.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");

const ROOT = path.resolve(__dirname, "..");
const RENDERER = path.join(ROOT, "build", "renderer", "workbench.html");
const hasDisplay = process.platform !== "linux" || !!process.env.DISPLAY || !!process.env.WAYLAND_DISPLAY;
const skip = !fs.existsSync(RENDERER)
  ? "the renderer build is absent (run npm run build first)"
  : !hasDisplay
    ? "no display is available to launch Electron"
    : false;
const { prepareElectronWorkspace, workspace: makeWorkspace } = require("./fixtures/electronCatalog.cjs");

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

async function waitFor(check, timeoutMs = 20000) {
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

async function launchWorkbench(workspace, env) {
  const port = await freePort();
  const args = [".", `--remote-debugging-port=${port}`];
  if (process.platform === "linux") args.push("--no-sandbox");
  const child = spawn(require("electron"), args, { cwd: ROOT, env, stdio: "ignore" });
  const target = await waitFor(async () => {
    const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
    return list.find((page) => page.type === "page" && page.url.startsWith("hxapp://app"));
  });
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  });
  const evaluate = (expression) =>
    new Promise((resolve) => {
      const next = ++id;
      pending.set(next, (message) => resolve(message.result?.result?.value));
      ws.send(
        JSON.stringify({
          id: next,
          method: "Runtime.evaluate",
          params: { expression, returnByValue: true, awaitPromise: true },
        }),
      );
    });
  await waitFor(
    async () => await evaluate('document.title === "Workbench" && document.querySelectorAll(".tile").length > 0'),
  );
  return { child, ws, evaluate };
}

test(
  "a managed import survives source removal and restarts offline without any location prompt",
  { skip },
  async () => {
    const workspace = makeWorkspace();
    const env = await prepareElectronWorkspace(workspace);
    for (let launch = 0; launch < 2; launch += 1) {
      let run;
      try {
        run = await launchWorkbench(workspace, env);
        assert.equal(await run.evaluate('document.querySelectorAll(".tile").length > 0'), true);
        assert.equal(await run.evaluate("window.__HX_BOOT__ !== undefined"), true);
      } finally {
        try {
          run?.ws.close();
        } catch {
          /* the app may already be closing */
        }
        await stop(run?.child);
      }
    }
    fs.rmSync(workspace, { recursive: true, force: true });
  },
);
