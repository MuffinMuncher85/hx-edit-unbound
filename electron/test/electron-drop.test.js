"use strict";

// Native desktop-drop regression: the real Workbench page and preload resolve real desktop files, send each to
// Main, display its per-file state and confirm a fresh physical Floor read. It is opt-in because it writes
// disposable files to the connected USB Floor and leaves its library and slots as it found them.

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
  ? "set HX_UNBOUND_DROP_SMOKE=1 with a physical Floor connected to run the native desktop-drop smoke"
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

/** Loads the real Workbench page and CDP helpers for a running Electron process. */
async function inspectPage(port) {
  const target = await waitFor(async () => {
    const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
    return list.find((page) => page.type === "page" && page.url.startsWith("hxapp://app"));
  }, 60000);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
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
  await evaluate(`(() => {
    window.__dropProbeMessages = [];
    window.__dropStates = [];
    window.hxApi.addEventListener("message", (event) => window.__dropProbeMessages.push(event.data));
    new MutationObserver(() => {
      for (const row of document.querySelectorAll(".dropresult"))
        window.__dropStates.push({
          name: row.querySelector("b")?.textContent || "",
          state: row.getAttribute("data-state"),
          text: row.textContent,
        });
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    return true;
  })()`);
  return { ws, send, evaluate, errors };
}

/** Opens one of the two file drawers by its real rail button. */
async function openDrawer(evaluate, label) {
  await evaluate(`(() => {
    const button = [...document.querySelectorAll("#rail button")].find((item) => item.textContent.trim() === ${JSON.stringify(label)});
    button?.click();
    return !!button;
  })()`);
  await waitFor(() => evaluate('!!document.getElementById("drawer") && !document.getElementById("drawer").hidden'));
}

/** Supplies a real desktop path through Chromium's file input, then dispatches the drawer's native drop event. */
async function dispatchDesktopDrop(send, evaluate, drawer, file) {
  await openDrawer(evaluate, drawer);
  await evaluate(`(() => {
    document.getElementById("__dropProbe")?.remove();
    window.__dropProbeMessages = [];
    window.__dropStates = [];
    const input = document.createElement("input");
    input.type = "file";
    input.id = "__dropProbe";
    input.style.display = "none";
    document.body.appendChild(input);
    return true;
  })()`);
  const document = await send("DOM.getDocument", { depth: -1 });
  const query = await send("DOM.querySelector", {
    nodeId: document.result.root.nodeId,
    selector: "#__dropProbe",
  });
  await send("DOM.setFileInputFiles", { nodeId: query.result.nodeId, files: [file] });
  const offered = await evaluate(`(() => {
    const input = document.getElementById("__dropProbe");
    const transfer = new DataTransfer();
    for (const entry of input.files) transfer.items.add(entry);
    document.getElementById("drawer").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
    return input.files.length;
  })()`);
  assert.equal(offered, 1);
}

/** Waits for the named per-file row to leave its pending states, returning its visible outcome. */
async function waitForRow(evaluate, name) {
  return waitFor(
    () =>
      evaluate(`(() => {
        const row = [...document.querySelectorAll(".dropresult")].find((item) => item.querySelector("b")?.textContent === ${JSON.stringify(name)});
        return row && ["confirmed", "unchanged", "refused", "unknown", "failed"].includes(row.getAttribute("data-state"))
          ? { state: row.getAttribute("data-state"), text: row.textContent }
          : null;
      })()`),
    60000,
  );
}

/** Reads User IR slots afresh after the Floor's clear operation (with no requested slots to clear). */
function readIrSlots(evaluate) {
  return evaluate(`new Promise((resolve) => {
    const listener = (event) => {
      if (event.data?.type !== "state") return;
      window.hxApi.removeEventListener("message", listener);
      resolve(event.data.state.irs);
    };
    window.hxApi.addEventListener("message", listener);
    window.hxApi.postMessage(JSON.stringify({ name: "clear", value: { slots: [] } }));
    setTimeout(() => resolve(null), 60000);
  })`);
}

/** Clears one disposable IR slot and waits for a state read that no longer lists it. */
function clearIrSlot(evaluate, slot) {
  return evaluate(`new Promise((resolve) => {
    const listener = (event) => {
      if (event.data?.type !== "state" || event.data.state.irs.some((item) => item.slot === ${slot})) return;
      window.hxApi.removeEventListener("message", listener);
      resolve(true);
    };
    window.hxApi.addEventListener("message", listener);
    window.hxApi.postMessage(JSON.stringify({ name: "clear", value: { slots: [${slot}] } }));
    setTimeout(() => resolve(false), 60000);
  })`);
}

/** Reads the capture store through a new version-aware renderer request and its matching response. */
function readStore(evaluate, requestId) {
  return evaluate(`new Promise((resolve) => {
    const listener = (event) => {
      const operation = event.data?.operation;
      if (event.data?.type !== "firmwareOperation" || operation?.id !== ${requestId}) return;
      window.hxApi.removeEventListener("message", listener);
      resolve(operation.state === "confirmed"
        ? { ok: true, entries: operation.value?.entries || [] }
        : { ok: false, state: operation.state, detail: operation.detail || "" });
    };
    window.hxApi.addEventListener("message", listener);
    window.hxApi.postMessage(JSON.stringify({ name: "firmware", value: { id: ${requestId}, method: "capture-store", params: { action: "list" } } }));
    setTimeout(() => resolve({ ok: false, state: "timeout", detail: "the store read timed out" }), 60000);
  })`);
}

/** Removes only this smoke's confirmed store capture through the shared permanent coordinator. */
function removeStoreCapture(evaluate, captureId) {
  return evaluate(`new Promise((resolve) => {
    const listener = (event) => {
      const outcome = event.data?.outcome;
      if (event.data?.type !== "captureTransfer" || outcome?.capture?.captureId !== ${JSON.stringify(captureId)} ||
          !["confirmed", "unchanged", "refused", "unknown", "failed"].includes(outcome.state)) return;
      window.hxApi.removeEventListener("message", listener);
      resolve({ state: outcome.state, reason: outcome.reason || "", address: outcome.address });
    };
    window.hxApi.addEventListener("message", listener);
    window.hxApi.postMessage(JSON.stringify({ name: "levels", value: { do: "floorRemove", arg: ${JSON.stringify(captureId)}, key: "original" } }));
    setTimeout(() => resolve({ state: "timeout", reason: "the cleanup timed out" }), 60000);
  })`);
}

test("native desktop drops reach the IR and Capture drawers on a physical Floor", { skip }, async (t) => {
  const electronPath = require("electron");
  const port = await freePort();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "hx-electron-drop-"));
  const env = await prepareElectronWorkspace(workspace);
  delete env.HX_UNBOUND_LIVE_FIXTURE;
  delete env.HX_UNBOUND_TS_DEMO;
  const stamp = Date.now();
  const irName = `drop-smoke-${stamp}-ir.wav`;
  const captureName = `drop-smoke-${stamp}-capture.nam`;
  const irFile = path.join(workspace, irName);
  const captureFile = path.join(workspace, captureName);
  fs.copyFileSync(path.join(ROOT, "test", "fixtures", "drop-imports", "valid-ir.wav"), irFile);
  fs.copyFileSync(path.join(ROOT, "test", "fixtures", "drop-imports", "valid-capture.nam"), captureFile);
  const args = [".", `--remote-debugging-port=${port}`];
  if (process.platform === "linux") args.push("--no-sandbox");
  const child = spawn(electronPath, args, { cwd: ROOT, env, stdio: "ignore" });
  const page = await inspectPage(port).catch(async (error) => {
    await stop(child);
    fs.rmSync(workspace, { recursive: true, force: true });
    throw error;
  });
  let irSlot = null;
  let captureId = null;
  let irCleaned = false;
  let storeCleaned = false;
  try {
    t.diagnostic(`IR desktop path: ${irFile}`);
    t.diagnostic(`Capture desktop path: ${captureFile}`);
    const baselineIr = await readIrSlots(page.evaluate);
    const baselineStore = await readStore(page.evaluate, 9000001);
    assert.ok(Array.isArray(baselineIr));
    assert.equal(baselineStore.ok, true);

    await dispatchDesktopDrop(page.send, page.evaluate, "IRs", irFile);
    const irRow = await waitForRow(page.evaluate, irName);
    assert.equal(irRow.state, "confirmed");
    assert.ok(irRow.text.includes(irName));
    const irMatch = irRow.text.match(/User IR slot (\d+)/);
    assert.ok(irMatch, `the IR row must name its confirmed slot: ${irRow.text}`);
    irSlot = Number(irMatch[1]);
    const irStates = await page.evaluate("window.__dropStates");
    assert.ok(irStates.some((row) => row.name === irName && row.state === "queued"));
    const irRead = await readIrSlots(page.evaluate);
    assert.ok(irRead.some((row) => row.slot === irSlot && row.name === path.basename(irName, ".wav")));
    t.diagnostic(`Confirmed IR drop: User IR slot ${irSlot} (${irName})`);
    assert.equal(await clearIrSlot(page.evaluate, irSlot), true);
    irCleaned = true;
    assert.deepEqual(await readIrSlots(page.evaluate), baselineIr);

    await page.evaluate(`(() => {
      window.__dropProbeMessages = [];
      window.__dropStates = [];
      const transfer = new DataTransfer();
      transfer.items.add(new File(["{}"], "ghost.wav", { type: "application/octet-stream" }));
      document.getElementById("drawer").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
      return true;
    })()`);
    const ghostRow = await waitForRow(page.evaluate, "ghost.wav");
    assert.match(ghostRow.text, /could not be resolved|not imported/i);
    assert.ok(["refused", "unknown", "failed"].includes(ghostRow.state));
    assert.deepEqual(await readIrSlots(page.evaluate), baselineIr, "an unresolvable drop must not change the Floor");

    await dispatchDesktopDrop(page.send, page.evaluate, "Captures", captureFile);
    const captureRow = await waitForRow(page.evaluate, captureName);
    assert.equal(captureRow.state, "confirmed");
    const captureMatch = captureRow.text.match(/Store number (\d+)/);
    assert.ok(captureMatch, `the capture row must name its confirmed store number: ${captureRow.text}`);
    const captureSlot = Number(captureMatch[1]);
    const messages = await page.evaluate("window.__dropProbeMessages");
    const confirmed = messages.find(
      (message) =>
        message.type === "captureTransfer" && message.name === captureName && message.outcome?.state === "confirmed",
    );
    assert.ok(confirmed, "the typed capture outcome must name the exact dropped file");
    assert.equal(confirmed.outcome.address.storage, "store");
    assert.equal(confirmed.outcome.address.number, captureSlot);
    captureId = confirmed.outcome.capture.captureId;
    const captureStates = await page.evaluate("window.__dropStates");
    assert.ok(
      captureStates.some((row) => row.name === captureName && row.state === "queued"),
      "the drop must record the operation start",
    );
    const listed = await readStore(page.evaluate, 9000002);
    assert.equal(listed.ok, true);
    const stored = listed.entries.find((entry) => entry.number === captureSlot);
    assert.ok(stored, "a fresh store read must show the dropped capture");
    assert.equal(stored.version ?? stored.kind, "original");
    assert.equal(stored.identity, confirmed.outcome.capture.contentIdentity.slice(0, 32));
    const captureDisplayName = path.basename(captureName, ".nam");
    const drawerRow = await waitFor(async () => {
      const rows = await page.evaluate(`[...document.querySelectorAll("#drawer .caplist .caprow")].map((row) => ({
        name: row.querySelector("b")?.textContent || "",
        slot: row.querySelector("em")?.textContent || "",
        sub: row.querySelector("small")?.textContent || "",
      }))`);
      return rows.find((row) => row.name === captureDisplayName) || null;
    });
    assert.equal(drawerRow.slot, "store " + captureSlot);
    assert.deepEqual(await readIrSlots(page.evaluate), baselineIr, "a capture-store drop must not consume an IR slot");
    t.diagnostic(`Confirmed Capture drop: Store number ${captureSlot} (${captureName})`);
    const removed = await removeStoreCapture(page.evaluate, captureId);
    assert.equal(removed.state, "confirmed");
    storeCleaned = true;
    const afterCleanup = await readStore(page.evaluate, 9000003);
    assert.equal(afterCleanup.ok, true);
    assert.equal(
      afterCleanup.entries.some((entry) => entry.number === captureSlot),
      false,
    );
    assert.deepEqual(afterCleanup.entries, baselineStore.entries);
    assert.deepEqual(page.errors, []);
  } finally {
    try {
      if (irSlot !== null && !irCleaned) await clearIrSlot(page.evaluate, irSlot);
      if (captureId !== null && !storeCleaned) await removeStoreCapture(page.evaluate, captureId);
    } catch {
      /* best effort: the assertions above are the reported result */
    }
    try {
      page.ws.close();
    } catch {
      /* the app may already be closing */
    }
    await stop(child);
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});
