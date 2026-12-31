import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { FloorLookSettings, FloorPackState } from "../../src/domain/backend/live/floor/types";
import type { LiveHost } from "../../src/domain/backend/live/liveTypes";
import { LiveLibraryService } from "../../src/main/services/LiveLibraryService";
import type { PythonRuntime } from "../../src/main/services/PythonRuntimeLocator";
import { LiveFloorService, type LiveFloorServiceOptions } from "../../src/main/services/floor/LiveFloorService";
import { downloadCompleted } from "../../src/main/services/floor/FloorServiceSession";
import type { FloorAssetFolders } from "../../src/main/services/floor/FloorStoreBuilder";

const folders: string[] = [];
const fakeToolPath = resolve(__dirname, "..", "fixtures", "floor-tool", "fake-tool.mjs");
const fakeTool = readFileSync(fakeToolPath, "utf8");
async function workspace(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "hx-live-floor-"));
  folders.push(folder);
  return folder;
}

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

async function fixture() {
  const root = await workspace();
  const libraryFolder = join(root, "NAM Library");
  await mkdir(libraryFolder, { recursive: true });
  const renderer = join(root, "renderer");
  const captures = join(renderer, "static", "img", "nam_capture_icons");
  const scenes = join(renderer, "static", "img", "focus_backgrounds", "backgrounds");
  const models = join(renderer, "static", "img", "helix_model_icons", "hxedit");
  await mkdir(captures, { recursive: true });
  await mkdir(scenes, { recursive: true });
  await mkdir(models, { recursive: true });
  await writeFile(join(captures, "icons.json"), JSON.stringify({ icons: [] }));
  await writeFile(join(scenes, "studio.png"), "scene");
  await mkdir(join(renderer, "static", "img", "helix_model_icons"), { recursive: true });
  await writeFile(join(renderer, "static", "img", "helix_model_icons", "icons.json"), JSON.stringify({ icons: {} }));
  const toolRoot = join(root, "tools");
  await mkdir(join(toolRoot, "helix-floor", "floor", "auto"), { recursive: true });
  await writeFile(join(toolRoot, "helix-floor", "floor", "auto", "floor_look.py"), fakeTool);
  await writeFile(join(toolRoot, "helix-floor", "floor", "store_input.py"), "CONTRACT = 2\n");
  const resources = join(root, "res");
  await mkdir(resources, { recursive: true });
  for (const name of ["HelixModelDefs.bin", "HX_ModelCatalog.bin", "HelixControls.json"]) {
    await writeFile(join(resources, name), "x");
  }
  const liveJson = join(root, "live.json");
  await writeFile(liveJson, "{}");
  const dataFolder = join(root, "data");
  const settings: FloorLookSettings = {
    floorLiveJson: liveJson,
    floorLook: { assign: { default: "studio", category: { amp: "studio" } } },
  };
  const library = new LiveLibraryService({ folder: libraryFolder });
  const host = {
    state: { captures: [], versionCaptures: [] },
    look: {},
    currentPreset: { modified: false },
  } as unknown as LiveHost;
  let leased = false;
  let acquired = 0;
  let released = 0;
  const saved: Record<string, unknown>[] = [];
  const emitted: unknown[] = [];
  const options: LiveFloorServiceOptions = {
    library,
    settings,
    dataFolder,
    rendererRoot: renderer,
    floorArt: true,
    env: { HOME: join(root, "home") },
    folders: { captures, scenes, models } satisfies FloorAssetFolders,
    toolRoots: [toolRoot],
    runtime: {
      command: process.execPath,
      script: "",
      cwd: "",
      converter: "",
      requirements: "",
      source: "explicit",
    } satisfies PythonRuntime,
    currentHost: () => (leased ? null : host),
    currentSlots: () => null,
    lease: {
      acquire: async () => {
        acquired += 1;
        leased = true;
      },
      release: async () => {
        released += 1;
        leased = false;
      },
    },
    emit: (messages) => emitted.push(messages),
    saveSettings: () => saved.push({ ...settings }),
    usbReady: true,
    spawnProcess: (_command, args, env) =>
      spawn(process.execPath, [fakeToolPath, ...args.slice(1)], {
        env,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      }),
  };
  return {
    service: new LiveFloorService(options),
    root,
    libraryFolder,
    host: host as unknown as {
      state: { captures: unknown[] };
      look: Record<string, unknown>;
      currentPreset: { modified: boolean };
    },
    settings,
    saved,
    emitted,
    counts: () => ({ acquired, released, leased }),
    records: {
      sent: join(libraryFolder, "floor-sent.json"),
      seen: join(libraryFolder, "floor-seen.json"),
      restart: join(libraryFolder, "floor-restart.json"),
      send: join(libraryFolder, "floor-send.json"),
    },
  };
}

function floorState(service: LiveFloorService): FloorPackState {
  const messages = service.messages();
  const floor = messages.find((message) => message.type === "floor");
  if (!floor || floor.type !== "floor") throw new Error("no floor message");
  return floor.floor as unknown as FloorPackState;
}

async function waitFor(check: () => boolean, timeout = 5000): Promise<void> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline && !check()) await new Promise((resolve) => setTimeout(resolve, 20));
  if (!check()) throw new Error("timed out waiting for the fake Floor tool");
}

describe("downloadCompleted", () => {
  function options(settings: FloorLookSettings): LiveFloorServiceOptions {
    return { settings, dataFolder: "/data" } as unknown as LiveFloorServiceOptions;
  }

  it("preserves a valid recorded variant when another variant finishes downloading", () => {
    const realGear = join("/data", "art", "real-gear");
    const settings: FloorLookSettings = {
      showGearAs: "real-named",
      realNames: true,
      realGearArt: { folder: realGear, variant: "named" },
    };
    const done = downloadCompleted(
      options(settings),
      { variant: "plain", running: false, count: 2, folder: join(realGear, "plain") },
      null,
    );
    expect(done).toBe("plain");
    expect(settings.showGearAs).toBe("real-named");
    expect(settings.realGearArt).toEqual({ folder: realGear, variant: "named" });
  });

  it("records the downloaded variant when no valid variant was recorded", () => {
    const realGear = join("/data", "art", "real-gear");
    const settings: FloorLookSettings = { showGearAs: "real-named", realNames: true };
    downloadCompleted(
      options(settings),
      { variant: "plain", running: false, count: 2, folder: join(realGear, "plain") },
      null,
    );
    expect(settings.realGearArt).toEqual({ folder: realGear, variant: "plain" });
  });

  it("materializes an absent display choice before rewriting the art record", () => {
    const realGear = join("/data", "art", "real-gear");
    const settings: FloorLookSettings = {
      realNames: true,
      realGearArt: { folder: realGear, variant: "named" },
    };
    downloadCompleted(
      options(settings),
      { variant: "plain", running: false, count: 2, folder: join(realGear, "plain") },
      null,
    );
    expect(settings.showGearAs).toBe("real-named");
    expect(settings.realGearArt).toEqual({ folder: realGear, variant: "named" });
  });
});

describe("LiveFloorService", () => {
  it("persists the gear choice and saves a look store even before the first send", async () => {
    const fx = await fixture();
    try {
      const answer = await fx.service.handle({ do: "use", choice: "real-named" });
      expect(answer.some((message) => message.type === "floor" || message.type === "notice")).toBe(true);
      expect(fx.settings).toMatchObject({ showGearAs: "real-named", realNames: true });
      expect(fx.settings.realGearArt).toMatchObject({ variant: "named" });
      expect(fx.saved).toHaveLength(1);
      const saved = await fx.service.saveLook();
      expect(saved.some((message) => message.type === "notice")).toBe(true);
      expect(existsSync(fx.records.send)).toBe(true);
      const store = JSON.parse(await readFile(fx.records.send, "utf8")) as { nam?: { slots?: unknown; set?: unknown } };
      expect(store.nam?.slots).toBeUndefined();
      expect(store.nam?.set).toBeUndefined();
      expect(fx.counts()).toEqual({ acquired: 0, released: 0, leased: false });
    } finally {
      await fx.service.close();
    }
  });

  it("sends through the pinned tool, keeps the record and marks a restart", async () => {
    const fx = await fixture();
    try {
      const initial = await fx.service.handle({ do: "send" });
      expect(initial.some((message) => message.type === "floor")).toBe(true);
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline && !existsSync(fx.records.seen))
        await new Promise((resolve) => setTimeout(resolve, 20));
      expect(existsSync(fx.records.sent)).toBe(true);
      expect(existsSync(fx.records.seen)).toBe(true);
      await waitFor(() => existsSync(fx.records.restart));
      expect(existsSync(fx.records.restart)).toBe(true);
      expect(fx.counts()).toEqual({ acquired: 1, released: 1, leased: false });
      await waitFor(() => floorState(fx.service).transfer?.state === "done");
      const page = floorState(fx.service);
      expect(page.pending).toBe(false);
      expect(page.transfer).toMatchObject({ action: "send", state: "done" });
      expect(page.rows.find((row) => row.id === "3d")?.floor).toMatchObject({ state: "on" });
      expect(fx.emitted.length).toBeGreaterThan(0);
    } finally {
      await fx.service.close();
    }
  });

  it("reads the Floor without requiring the developer file and keeps the reading", async () => {
    const fx = await fixture();
    try {
      delete (fx.settings as { floorLiveJson?: string }).floorLiveJson;
      await fx.service.handle({ do: "check" });
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline && !existsSync(fx.records.seen))
        await new Promise((resolve) => setTimeout(resolve, 20));
      const seen = JSON.parse(await readFile(fx.records.seen, "utf8")) as { ok: boolean; manifest?: unknown };
      expect(seen.ok).toBe(true);
      expect(seen.manifest).toBeTruthy();
      expect(fx.counts()).toEqual({ acquired: 1, released: 1, leased: false });
    } finally {
      await fx.service.close();
    }
  });

  it("requires an explicit discard decision when the preset has unsaved edits", async () => {
    const fx = await fixture();
    try {
      fx.host.currentPreset.modified = true;
      const refused = await fx.service.handle({ do: "send" });
      expect(refused.some((message) => message.type === "notice" && message.text.includes("Save or discard"))).toBe(
        true,
      );
      expect(fx.counts()).toEqual({ acquired: 0, released: 0, leased: false });
      await fx.service.handle({ do: "send", discard: true });
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline && !existsSync(fx.records.seen))
        await new Promise((resolve) => setTimeout(resolve, 20));
      expect(existsSync(fx.records.seen)).toBe(true);
      expect(fx.counts()).toEqual({ acquired: 1, released: 1, leased: false });
    } finally {
      await fx.service.close();
    }
  });

  it("applies the look, writes floor-look.json and remembers it in the transfer state", async () => {
    const fx = await fixture();
    try {
      await fx.service.handle({ do: "send", discard: true });
      await waitFor(() => existsSync(fx.records.seen));
      await waitFor(() => floorState(fx.service).transfer?.state === "done");
      await fx.service.handle({ do: "apply", discard: true });
      const lookRecord = join(fx.libraryFolder, "floor-look.json");
      await waitFor(() => existsSync(lookRecord));
      const look = JSON.parse(await readFile(lookRecord, "utf8")) as { ram: string; missing: unknown[] };
      expect(look.ram).toBe("live");
      expect(look.missing).toEqual([]);
      await waitFor(() => floorState(fx.service).transfer?.state === "done");
      expect(floorState(fx.service).transfer).toMatchObject({ action: "look", state: "done" });
      expect(fx.counts()).toEqual({ acquired: 2, released: 2, leased: false });
    } finally {
      await fx.service.close();
    }
  });
});
