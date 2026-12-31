"use strict";

// Native desktop-drop regression: the real Workbench page/preload resolves real input files, sends them to Main,
// and publishes per-file outcomes. It is opt-in because the live fixture does not represent a physical Floor read-back.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const { prepareElectronWorkspace } = require("./fixtures/electronCatalog.cjs");

const ROOT = path.resolve(__dirname, "..");
const RENDERER = path.join(ROOT, "build", "renderer", "workbench.html");
const optedIn = process.env.HX_UNBOUND_DROP_SMOKE === "1";
const hasDisplay = process.platform !== "linux" || !!process.env.DISPLAY || !!process.env.WAYLAND_DISPLAY;
const skip = !optedIn
  ? "set HX_UNBOUND_DROP_SMOKE=1 to run the native desktop-drop smoke"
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

test("a native desktop drop reaches the real Workbench page and shows a per-file outcome", { skip }, async () => {
  const electronPath = require("electron");
  const port = await freePort();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "hx-electron-drop"));
  const env = await prepareElectronWorkspace(workspace);
  env.HX_UNBOUND_LIVE_FIXTURE = "1";
  delete env.HX_UNBOUND_TS_DEMO;
  const captureFile = path.join(workspace, "desktop-capture.nam");
  fs.copyFileSync(path.join(ROOT, "test", "fixtures", "drop-imports", "valid-capture.nam"), captureFile);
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
    await evaluate(
      `(() => { const button = [...document.querySelectorAll('#rail button')].find(item => /^Ir/i.test(item.textContent.trim())); button?.click(); return !!button; })()`,
    );
    await waitFor(() => evaluate('!!document.getElementById("drawer") && !document.getElementById("drawer").hidden'));
    await evaluate(
      `(() => { const input = document.createElement('input'); input.type='file'; input.id='__dropProbe'; input.style.display='none'; document.body.appendChild(input); return true; })()`,
    );
    const document = await send("DOM.getDocument", { depth: -1 });
    const query = await send("DOM.querySelector", {
      nodeId: document.result.root.nodeId,
      selector: "#__dropProbe",
    });
    await send("DOM.setFileInputFiles", { nodeId: query.result.nodeId, files: [captureFile] });
    const pathResolved = await evaluate(
      `(() => { const input = document.getElementById('__dropProbe'); const dt = new DataTransfer(); for (const file of input.files) dt.items.add(file); document.getElementById('drawer').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); return input.files.length; })()`,
    );
    assert.equal(pathResolved, 1);
    const row = await waitFor(() =>
      evaluate(
        `(() => { const row = document.querySelector('.dropresult'); return row ? { text: row.textContent, state: row.getAttribute('data-state') } : null; })()`,
      ),
    );
    assert.match(row.text, /desktop-capture\.nam/);
    assert.match(row.state, /confirmed|refused|unknown|failed|unchanged/);

    await evaluate(
      `(() => { const dt = new DataTransfer(); dt.items.add(new File(['{}'], 'ghost.nam', { type: 'application/octet-stream' })); document.getElementById('drawer').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); return true; })()`,
    );
    const ghost = await waitFor(() =>
      evaluate(
        `(() => [...document.querySelectorAll('.dropresult')].find(row => row.textContent.includes('ghost.nam'))?.textContent || null)()`,
      ),
    );
    assert.match(ghost, /could not be resolved|not imported/i);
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
