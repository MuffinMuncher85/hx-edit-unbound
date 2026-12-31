import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { LiveHost } from "../../src/domain/backend/live/liveTypes";
import { parseIconRules } from "../../src/domain/backend/library";
import { LiveLibraryService } from "../../src/main/services/LiveLibraryService";
import { buildFloorStore, type FloorAssetFolders } from "../../src/main/services/floor/FloorStoreBuilder";

const folders: string[] = [];
async function workspace(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "hx-floor-store-"));
  folders.push(folder);
  return folder;
}

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

async function assets(folder: string): Promise<{ folders: FloorAssetFolders; data: string }> {
  const captures = join(folder, "captures");
  const full = join(folder, "full");
  const scenes = join(folder, "scenes");
  const models = join(folder, "models");
  await mkdir(captures, { recursive: true });
  await mkdir(full, { recursive: true });
  await mkdir(scenes, { recursive: true });
  await mkdir(models, { recursive: true });
  await writeFile(join(captures, "icons.json"), JSON.stringify({ icons: [{ id: "one", group: "amp", keywords: [] }] }));
  await writeFile(join(captures, "one.png"), "small");
  await writeFile(join(full, "one.png"), "full");
  await writeFile(join(scenes, "studio.png"), "scene");
  return {
    folders: { captures, capturesfull: full, scenes, models },
    data: join(folder, "data"),
  };
}

function host(rows: { slot: number; id: string; name: string; icon: string }[]): LiveHost {
  return {
    state: { captures: rows, versionCaptures: [] },
  } as unknown as LiveHost;
}

function library(folder: string): LiveLibraryService {
  return new LiveLibraryService({ folder: join(folder, "NAM Library") });
}

function iconLibrary(folder: string): LiveLibraryService {
  return new LiveLibraryService({
    folder: join(folder, "NAM Library"),
    iconRules: parseIconRules({ icons: [{ id: "one", group: "amp", keywords: ["Plexi"] }], generic: { amp: ["one"] } }),
  });
}

function listReply(entries: readonly { number: number; name: string }[]): Map<number, unknown> {
  const rows: Array<Map<number, unknown>> = entries.map(
    (entry) =>
      new Map<number, unknown>([
        [11, entry.number],
        [5, 2],
        [8, entry.name],
        [9, new Uint8Array([entry.number])],
      ]),
  );
  return new Map<number, unknown>([
    [1, entries.length],
    [2, rows],
  ]);
}

function storeHost(rows: { slot: number; id: string; name: string; icon: string }[], store: boolean): LiveHost {
  let requests = 0;
  return {
    state: { captures: rows, versionCaptures: [] },
    syncEpoch: "store-connection",
    editor: {
      info: () => ({ fmt: 1, blocks: [[380, 3600]], ...(store ? { store: { fmt: 2, kinds: [2] } } : {}) }),
      librarian: {
        request: () => {
          requests += 1;
          return listReply([{ number: 7, name: "Plexi" }]);
        },
      },
    },
    requests: () => requests,
  } as unknown as LiveHost & { requests(): number };
}

describe("Floor store builder", () => {
  it("writes capture pictures by ident when the whole full-size set is present", async () => {
    const folder = await workspace();
    const { folders: art, data } = await assets(folder);
    const store = buildFloorStore({
      host: host([{ slot: 17, id: "cap", name: "My capture", icon: "one" }]),
      library: library(folder),
      settings: { floorLook: { assign: { default: "studio", category: { amp: "studio" } } } },
      env: {},
      rendererRoot: folder,
      dataFolder: data,
      folders: art,
    });
    expect(store.capturesReady).toBe(true);
    expect(store.captureSet).toBe(true);
    expect(store.packsNow).toMatchObject({
      gear: { base: "3d", overlay: null },
      names: "helix",
      captures: { count: 1, set: { id: "nam-gear-art", count: 1 } },
      scenes: { count: 1, ids: ["studio"] },
    });
    const nam = store.store["nam"] as { slots: Record<string, unknown>; set: Record<string, string> };
    expect(nam.slots["17"]).toEqual({ ident: "one" });
    expect(nam.set["one"]).toBe(join(art.capturesfull!, "one.png"));
    expect(store.sceneIds).toEqual(["studio"]);
  });

  it("does not substitute small icons for the full capture set", async () => {
    const folder = await workspace();
    const { folders: art, data } = await assets(folder);
    delete art.capturesfull;
    const store = buildFloorStore({
      host: host([{ slot: 17, id: "cap", name: "My capture", icon: "one" }]),
      library: library(folder),
      settings: {},
      env: {},
      rendererRoot: folder,
      dataFolder: data,
      folders: art,
    });
    expect(store.capturesReady).toBe(false);
    const nam = store.store["nam"] as { slots: Record<string, unknown>; set?: unknown };
    expect(nam.slots["17"]).toMatchObject({ icon: join(art.captures!, "one.png") });
    expect(nam.set).toBeUndefined();
  });

  it("uses a downloaded real-gear folder and builds the merged model folder for a send", async () => {
    const folder = await workspace();
    const { folders: art, data } = await assets(folder);
    const real = join(data, "art", "real-gear", "named");
    await mkdir(real, { recursive: true });
    await writeFile(join(real, "bass_agua51.png"), "real");
    const renderer = join(folder, "renderer");
    await mkdir(join(renderer, "static", "img", "helix_model_icons", "hxedit"), { recursive: true });
    await writeFile(
      join(renderer, "static", "img", "helix_model_icons", "icons.json"),
      JSON.stringify({ icons: { "AMP_HX_BASS_Agua51.png": { render: "bass_agua51", full: "full/bass_agua51.png" } } }),
    );
    await writeFile(join(renderer, "static", "img", "helix_model_icons", "hxedit", "AMP_HX_BASS_Agua51.png"), "3d");
    const store = buildFloorStore({
      host: host([]),
      library: library(folder),
      settings: {
        showGearAs: "real-named",
        realNames: true,
        realGearArt: { folder: join(data, "art", "real-gear"), variant: "named" },
      },
      env: {},
      rendererRoot: renderer,
      dataFolder: data,
      folders: art,
      withModels: true,
    });
    expect(store.choice).toBe("real-named");
    expect(store.gearFolder).toBe(real);
    expect(store.packsNow).toMatchObject({ gear: { overlay: { id: "real-gear", variant: "named", count: 1 } } });
    expect(store.modelFolder).toBe(join(data, "floor-art", "models-named"));
    const storeJson = store.store as { pictures: { models_dir: string } };
    expect(storeJson.pictures.models_dir).toBe(store.modelFolder);
  });

  it("does not select the recorded real-gear folder for a 3D display choice", async () => {
    const folder = await workspace();
    const { folders: art, data } = await assets(folder);
    const real = join(data, "art", "real-gear", "named");
    await mkdir(real, { recursive: true });
    await writeFile(join(real, "bass_agua51.png"), "real");
    const store = buildFloorStore({
      host: host([]),
      library: library(folder),
      settings: {
        showGearAs: "real-3d",
        realNames: true,
        realGearArt: { folder: join(data, "art", "real-gear"), variant: "named" },
      },
      env: {},
      rendererRoot: folder,
      dataFolder: data,
      folders: art,
      withModels: true,
    });
    expect(store.choice).toBe("real-3d");
    expect(store.gearFolder).toBeNull();
    expect(store.packsNow).toMatchObject({ gear: { overlay: null } });
  });

  it("uses store Model numbers for pictures when the current firmware reports a store", async () => {
    const folder = await workspace();
    const { folders: art, data } = await assets(folder);
    const host = storeHost([{ slot: 17, id: "cap", name: "My capture", icon: "one" }], true);
    const store = buildFloorStore({
      host,
      library: iconLibrary(folder),
      settings: {},
      env: {},
      rendererRoot: folder,
      dataFolder: data,
      folders: art,
    });
    const nam = store.store["nam"] as { slots: Record<string, unknown> };
    expect(nam.slots).toEqual({ "7": { ident: "one" } });
    expect(nam.slots["17"]).toBeUndefined();
    expect((host as unknown as { requests(): number }).requests()).toBe(1);
  });

  it("keeps IR-slot picture numbers when the current firmware has no store", async () => {
    const folder = await workspace();
    const { folders: art, data } = await assets(folder);
    const host = storeHost([{ slot: 17, id: "cap", name: "My capture", icon: "one" }], false);
    const store = buildFloorStore({
      host,
      library: iconLibrary(folder),
      settings: {},
      env: {},
      rendererRoot: folder,
      dataFolder: data,
      folders: art,
    });
    const nam = store.store["nam"] as { slots: Record<string, unknown> };
    expect(nam.slots).toEqual({ "17": { ident: "one" } });
    expect((host as unknown as { requests(): number }).requests()).toBe(0);
  });
});
