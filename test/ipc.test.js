"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { IPC_CHANNELS } = require("../build/shared/ipc");
const {
  IpcRouter,
  LibraryIpcController,
  PresetIpcController,
  SessionIpcController,
  ToneKeyIpcController,
} = require("../build/main/ipc");

test("main IPC controllers accept only their window and use the current library and key state", async () => {
  const handlers = new Map();
  let keyClosed = 0;
  let library = null;
  const mainWindow = {
    isDestroyed: () => false,
    webContents: { send: () => {} },
  };
  const keyWindow = {
    isDestroyed: () => false,
    webContents: { send: () => {} },
    close: () => {
      keyClosed += 1;
    },
  };
  const live = {
    keyFile: () => "/tmp/hx-tone-key",
    keySaved: () => true,
    validKey: (value) => typeof value === "string" && value.startsWith("t3k_pub_") && !/\s/.test(value),
    writeKey: (value) => live.writes.push(value),
    removeKey: () => {
      live.writes.push("removed");
    },
    writes: [],
  };
  const router = new IpcRouter({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    getMainWindow: () => mainWindow,
    getKeyWindow: () => keyWindow,
  });
  router.register(new LibraryIpcController(() => library));
  router.register(new PresetIpcController(() => library));
  router.register(new SessionIpcController({ getLocalApi: () => null, getBackendUrl: () => null }));
  router.register(new ToneKeyIpcController(live));

  assert.deepEqual(
    [...handlers.keys()].sort(),
    [
      IPC_CHANNELS.choose,
      IPC_CHANNELS.drop,
      IPC_CHANNELS.savePreset,
      IPC_CHANNELS.boot,
      IPC_CHANNELS.command,
      IPC_CHANNELS.liveStatus,
      IPC_CHANNELS.keyStatus,
      IPC_CHANNELS.keySave,
      IPC_CHANNELS.keyRemove,
      IPC_CHANNELS.keyClose,
    ].sort(),
  );

  // The main-window handlers reject the key window, and only look up the library when the request is allowed.
  assert.deepEqual(await handlers.get(IPC_CHANNELS.choose)({ sender: keyWindow.webContents }, { kind: "nam" }), []);
  assert.deepEqual(await handlers.get(IPC_CHANNELS.drop)({ sender: keyWindow.webContents }, {}), []);
  assert.deepEqual(await handlers.get(IPC_CHANNELS.savePreset)({ sender: keyWindow.webContents }), []);
  assert.deepEqual(await handlers.get(IPC_CHANNELS.boot)({ sender: keyWindow.webContents }), []);
  assert.deepEqual(await handlers.get(IPC_CHANNELS.command)({ sender: keyWindow.webContents }, { name: "undo" }), []);
  assert.deepEqual(await handlers.get(IPC_CHANNELS.liveStatus)({ sender: keyWindow.webContents }), { live: false });
  library = {
    choose: async (choice) => [{ type: "state", choice }],
    importDropped: async (request) => [{ type: "state", request }],
    exportPreset: async () => [{ type: "notice", text: "exported" }],
  };
  assert.deepEqual(await handlers.get(IPC_CHANNELS.choose)({ sender: mainWindow.webContents }, { kind: "nam" }), [
    { type: "state", choice: { kind: "nam" } },
  ]);
  assert.deepEqual(
    await handlers.get(IPC_CHANNELS.drop)(
      { sender: mainWindow.webContents },
      { kind: "captures", paths: ["/tmp/a.nam"] },
    ),
    [{ type: "state", request: { kind: "captures", paths: ["/tmp/a.nam"] } }],
  );
  assert.deepEqual(await handlers.get(IPC_CHANNELS.savePreset)({ sender: mainWindow.webContents }), [
    { type: "notice", text: "exported" },
  ]);
  library.choose = async () => {
    throw new Error("no dialog");
  };
  assert.deepEqual(await handlers.get(IPC_CHANNELS.choose)({ sender: mainWindow.webContents }, {}), [
    { type: "notice", text: "no dialog" },
  ]);

  // The key window handlers have their own sender guard and read the current key state.
  assert.equal(handlers.get(IPC_CHANNELS.keyStatus)({ sender: mainWindow.webContents }), null);
  assert.deepEqual(handlers.get(IPC_CHANNELS.keyStatus)({ sender: keyWindow.webContents }), {
    file: "/tmp/hx-tone-key",
    saved: true,
  });
  assert.equal(handlers.get(IPC_CHANNELS.keySave)({ sender: mainWindow.webContents }, "t3k_pub_ok").ok, false);
  assert.equal(handlers.get(IPC_CHANNELS.keySave)({ sender: keyWindow.webContents }, "bad").ok, false);
  assert.equal(handlers.get(IPC_CHANNELS.keySave)({ sender: keyWindow.webContents }, "t3k_pub_ok").ok, true);
  assert.deepEqual(live.writes, ["t3k_pub_ok"]);
  assert.equal(handlers.get(IPC_CHANNELS.keyRemove)({ sender: mainWindow.webContents }).ok, false);
  assert.equal(handlers.get(IPC_CHANNELS.keyRemove)({ sender: keyWindow.webContents }).ok, true);
  assert.equal(handlers.get(IPC_CHANNELS.keyClose)({ sender: mainWindow.webContents }), true);
  assert.equal(keyClosed, 0);
  assert.equal(handlers.get(IPC_CHANNELS.keyClose)({ sender: keyWindow.webContents }), true);
  assert.equal(keyClosed, 1);
});
