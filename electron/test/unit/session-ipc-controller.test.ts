import { describe, expect, it } from "vitest";

import { SessionIpcController } from "../../src/main/ipc/SessionIpcController";
import { IpcRouter } from "../../src/main/ipc/IpcRouter";
import { IPC_CHANNELS } from "../../src/shared/ipc/channels";

type Handler = (event: { sender: unknown }, request?: unknown) => unknown;

interface Harness {
  handlers: Map<string, Handler>;
  mainWindow: { isDestroyed(): boolean; webContents: object };
  keyWindow: { isDestroyed(): boolean; webContents: object };
  mainEvent: { sender: unknown };
  keyEvent: { sender: unknown };
  invoke(channel: string, request?: unknown): Promise<unknown>;
}

function harness(options: {
  getLocalApi: () => { handle(request: Request): Promise<Response> | Response } | null;
}): Harness {
  const handlers = new Map<string, Handler>();
  const mainWindow = { isDestroyed: () => false, webContents: { send: () => {} } };
  const keyWindow = { isDestroyed: () => false, webContents: { send: () => {} } };
  const router = new IpcRouter({
    ipcMain: {
      handle: (channel: string, handler: Handler) => {
        handlers.set(channel, handler);
      },
    } as never,
    getMainWindow: () => mainWindow,
    getKeyWindow: () => keyWindow,
  });
  router.register(new SessionIpcController(options));
  return {
    handlers,
    mainWindow,
    keyWindow,
    mainEvent: { sender: mainWindow.webContents },
    keyEvent: { sender: keyWindow.webContents },
    invoke: async (channel, request) => {
      const handler = handlers.get(channel);
      if (!handler) throw new Error(`No handler for ${channel}`);
      return await handler({ sender: mainWindow.webContents }, request);
    },
  };
}

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("session IPC controller", () => {
  it("accepts only the main window sender on every session channel", async () => {
    let localCalls = 0;
    const test = harness({
      getLocalApi: () => ({
        handle: async () => {
          localCalls += 1;
          return jsonResponse([]);
        },
      }),
    });
    const boot = test.handlers.get(IPC_CHANNELS.boot);
    const command = test.handlers.get(IPC_CHANNELS.command);
    const live = test.handlers.get(IPC_CHANNELS.liveStatus);
    expect(boot && (await boot(test.keyEvent))).toEqual([]);
    expect(command && (await command(test.keyEvent, { name: "undo" }))).toEqual([]);
    expect(live && (await live(test.keyEvent))).toEqual({ live: false });
    expect(localCalls).toBe(0);
  });

  it("serves boot, commands and live status from the current local session API", async () => {
    const requests: Array<{ url: string; method: string; body: string }> = [];
    const boot = [{ type: "catalog", catalog: {} }];
    const acted = [{ type: "state", state: { blocks: [] } }];
    const status = { live: true, name: "Test Preset", changed: true };
    let localApi = {
      handle: async (request: Request): Promise<Response> => {
        const body = request.method === "GET" ? "" : await request.text();
        requests.push({ url: new URL(request.url).pathname, method: request.method, body });
        if (request.url.endsWith("/api/boot")) return jsonResponse(boot);
        if (request.url.endsWith("/api/action")) return jsonResponse(acted);
        if (request.url.endsWith("/api/live")) return jsonResponse(status);
        return jsonResponse([], 404);
      },
    };
    const test = harness({ getLocalApi: () => localApi });
    expect(await test.invoke(IPC_CHANNELS.boot)).toEqual(boot);
    expect(await test.invoke(IPC_CHANNELS.command, { name: "tempo", value: 130 })).toEqual(acted);
    expect(await test.invoke(IPC_CHANNELS.liveStatus)).toEqual(status);
    expect(requests).toEqual([
      { url: "/api/boot", method: "GET", body: "" },
      { url: "/api/action", method: "POST", body: '{"name":"tempo","value":130}' },
      { url: "/api/live", method: "GET", body: "" },
    ]);
    localApi = {
      handle: async (request: Request): Promise<Response> => {
        if (request.url.endsWith("/api/boot")) return jsonResponse([{ type: "notice", text: "second session" }]);
        return jsonResponse([]);
      },
    };
    expect(await test.invoke(IPC_CHANNELS.boot)).toEqual([{ type: "notice", text: "second session" }]);
  });

  it("turns a failing session into notices and an offline live status", async () => {
    const test = harness({ getLocalApi: () => null });
    const boot = await test.invoke(IPC_CHANNELS.boot);
    expect(boot).toEqual([
      { type: "notice", text: "The Workbench session is not responding: The Workbench session is not ready." },
    ]);
    expect(await test.invoke(IPC_CHANNELS.command, { name: "undo" })).toMatchObject([{ type: "notice" }]);
    expect(await test.invoke(IPC_CHANNELS.liveStatus)).toEqual({
      live: false,
      error: "The Workbench session is not ready.",
    });
  });
});
