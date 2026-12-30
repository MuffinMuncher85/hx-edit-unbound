"use strict";

// Packaged Linux smoke for the managed catalog. Run under a virtual display (xvfb-run) with
// HX_UNBOUND_PACKAGED_EXE pointing at the packaged binary. It imports a synthetic fixture into an isolated userData
// root, deletes the source, then launches the packaged app twice to prove the Workbench opens after a restart.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");

const ROOT = path.resolve(__dirname, "..");
const PACKAGED = process.env.HX_UNBOUND_PACKAGED_EXE;
const hasDisplay = !!process.env.DISPLAY || !!process.env.WAYLAND_DISPLAY;
const skip =
  process.platform !== "linux"
    ? "the packaged Linux smoke runs only on Linux"
    : !PACKAGED
      ? "set HX_UNBOUND_PACKAGED_EXE to the packaged Linux executable"
      : !fs.existsSync(PACKAGED)
        ? `the packaged Linux executable is missing: ${PACKAGED}`
        : !hasDisplay
          ? "no display is available (run under xvfb-run)"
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

async function waitFor(check, timeoutMs = 30000) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await delay(200);
  }
  throw last || new Error("timed out waiting for the packaged Electron app");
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

async function launchPackagedWorkbench(env) {
  const port = await freePort();
  let diagnostics = "";
  const child = spawn(PACKAGED, [`--remote-debugging-port=${port}`, "--no-sandbox"], {
    cwd: ROOT,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", (chunk) => {
    diagnostics += String(chunk);
  });
  child.stderr?.on("data", (chunk) => {
    diagnostics += String(chunk);
  });
  let target;
  try {
    target = await waitFor(async () => {
      const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
      return list.find((page) => page.type === "page" && page.url.startsWith("hxapp://app"));
    });
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : String(error)} | exit=${child.exitCode} signal=${child.signalCode} | ${diagnostics.slice(-2500)}`,
    );
  }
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

test("the packaged Linux app opens the Workbench after source removal and a restart", { skip }, async () => {
  const workspace = makeWorkspace();
  const env = await prepareElectronWorkspace(workspace);
  for (let launch = 0; launch < 2; launch += 1) {
    let run;
    try {
      run = await launchPackagedWorkbench(env);
      assert.equal(await run.evaluate('document.querySelectorAll(".tile").length > 0'), true);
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
});
