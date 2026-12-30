import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  floorToolEnvironment,
  runFloorTool,
  type FloorToolRunOptions,
} from "../../src/main/services/floor/FloorToolRunner";
import { runtimeOf } from "../../src/main/workers/LiveWorkerSupport";

const tool = resolve(__dirname, "..", "fixtures", "floor-tool", "fake-tool.mjs");
const folders: string[] = [];
async function workspace(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "hx-floor-tool-"));
  folders.push(folder);
  return folder;
}

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

function run(
  action: "status" | "send" | "look" | "plan",
  recordPath: string,
  extra: Partial<FloorToolRunOptions> = {},
) {
  return runFloorTool({
    action,
    command: process.execPath,
    script: tool,
    recordPath,
    env: { ...process.env },
    ...extra,
  });
}

describe("Floor tool runner", () => {
  it("resolves the executable through the single Python runtime locator", () => {
    const runtime = runtimeOf({
      resources: "",
      rendererRoot: "",
      env: { HX_EDIT_NAM_PYTHON: process.execPath },
    });
    expect(runtime).toMatchObject({ command: process.execPath, source: "explicit" });
  });

  it("passes the Floor paths and UTF-8 mode to the tool", () => {
    expect(
      floorToolEnvironment(
        { HX_LIVE_JSON: "/old.json", HX_EDIT_RES: "/old-res", PYTHONIOENCODING: "latin-1", PATH: "/bin" },
        { liveJson: "/live.json" },
      ),
    ).toMatchObject({
      HX_LIVE_JSON: "/live.json",
      PYTHONIOENCODING: "utf-8",
      PATH: "/bin",
    });
    expect(floorToolEnvironment({ HX_EDIT_RES: "/old-res" }, {}).HX_EDIT_RES).toBeUndefined();
  });

  it("forwards JSON events and asks status for the full store when there is no record yet", async () => {
    const folder = await workspace();
    const record = join(folder, "floor-sent.json");
    const seen: string[] = [];
    const result = await run("status", record, { onEvent: (event) => seen.push(event.event) }).result;
    expect(result.error).toBeNull();
    expect(result.lastEvent?.event).toBe("status");
    expect(result.events.map((event) => event.event)).toEqual(["progress", "status"]);
    expect(seen).toEqual(["progress", "status"]);
    expect(result.lastEvent?.args).toContain("--full");
    await writeFile(record, "{}");
    const second = await run("status", record).result;
    expect(second.lastEvent?.args).not.toContain("--full");
  });

  it("leaves the record to the tool and reports its final event", async () => {
    const folder = await workspace();
    const record = join(folder, "floor-sent.json");
    const store = join(folder, "floor-send.json");
    await writeFile(store, "{}");
    const result = await run("send", record, { storePath: store }).result;
    const written = JSON.parse(await readFile(record, "utf8")) as { packs: unknown };
    expect(written.packs).toBeTruthy();
    expect(result.lastEvent?.event).toBe("done");
    expect(result.error).toBeNull();
  });

  it("turns an error event into a failed result", async () => {
    const folder = await workspace();
    const result = await run("status", join(folder, "floor-sent.json"), {
      env: { ...process.env, FLOOR_FAKE_ERROR: "1" },
    }).result;
    expect(result.error).toContain("Floor test failure");
    expect(result.lastEvent?.event).toBe("error");
  });

  it("cancels by writing the tool's cancel file and waiting for its cancelled event", async () => {
    const folder = await workspace();
    const record = join(folder, "floor-sent.json");
    let started: (() => void) | undefined;
    const ready = new Promise<void>((resolveReady) => {
      started = resolveReady;
    });
    const invocation = run("send", record, {
      env: { ...process.env, FLOOR_FAKE_CANCEL: "1" },
      onEvent: (event) => {
        if (event.event === "progress") started?.();
      },
      cancelGraceMs: 2000,
    });
    await ready;
    invocation.cancel();
    const result = await invocation.result;
    expect(result.cancelled).toBe(true);
    expect(result.lastEvent?.event).toBe("cancelled");
    expect(result.exitCode).toBe(2);
    expect(result.error).toBeNull();
  });

  it("times out a transfer and cancels the child", async () => {
    const folder = await workspace();
    const result = await run("send", join(folder, "floor-sent.json"), {
      env: { ...process.env, FLOOR_FAKE_CANCEL: "1" },
      timeoutMs: 150,
      cancelGraceMs: 1000,
    }).result;
    expect(result.error).toContain("timed out");
    expect(result.cancelled).toBe(true);
  });
});
